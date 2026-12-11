import {
    Injectable,
    BadRequestException,
    NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import {
    DataSource,
    EntityManager,
    Repository,
} from 'typeorm';
import { CourseModule } from './entities/course-module.entity';
import { Course } from '../courses/entities/course.entity';
import { UpdateModuleDto } from './dto/modules.dto';

@Injectable()
export class ModulesRepository {
    constructor(
        @InjectRepository(CourseModule)
        private readonly modulesRepository: Repository<CourseModule>,
        private readonly dataSource: DataSource,
    ) {}

    async create(
        data: Partial<CourseModule>,
    ): Promise<CourseModule> {
        return await this.dataSource.transaction(
            async (manager) => {
                const repository =
                    manager.getRepository(CourseModule);

                await this.lockCourse(
                    manager,
                    data.cursoId!,
                );

                const total = await repository.count({
                    where: {
                        cursoId: data.cursoId,
                    },
                });

                if (data.orden !== total + 1) {
                    throw new BadRequestException(
                        `El nuevo módulo debe ocupar la posición ${total + 1}`,
                    );
                }

                const modulo = repository.create(data);

                return await repository.save(modulo);
            },
        );
    }

    async findByCourse(
        courseId: string,
    ): Promise<CourseModule[]> {
        return await this.modulesRepository.find({
            where: {
                cursoId: courseId,
            },
            order: {
                orden: 'ASC',
                id: 'ASC',
            },
        });
    }

    async findOne(
        id: string,
    ): Promise<CourseModule | null> {
        return await this.modulesRepository.findOne({
            where: { id },
            relations: {
                curso: true,
            },
        });
    }

    async update(
        modulo: CourseModule,
        dto: UpdateModuleDto,
    ): Promise<CourseModule> {
        return await this.dataSource.transaction(
            async (manager) => {
                const repository =
                    manager.getRepository(CourseModule);

                await this.lockCourse(
                    manager,
                    modulo.cursoId,
                );

                const modules = await repository.find({
                    where: {
                        cursoId: modulo.cursoId,
                    },
                    order: {
                        orden: 'ASC',
                        id: 'ASC',
                    },
                });

                const currentIndex = modules.findIndex(
                    (item) => item.id === modulo.id,
                );

                if (currentIndex === -1) {
                    throw new NotFoundException(
                        'Módulo educativo no encontrado',
                    );
                }

                const currentModule = modules[currentIndex];

                const newOrder =
                    dto.orden ?? currentModule.orden;

                if (
                    newOrder < 1 ||
                    newOrder > modules.length
                ) {
                    throw new BadRequestException(
                        `El orden debe estar entre 1 y ${modules.length}`,
                    );
                }

                if (newOrder !== currentModule.orden) {
                    modules.splice(currentIndex, 1);
                    modules.splice(
                        newOrder - 1,
                        0,
                        currentModule,
                    );

                    await this.reorderModules(
                        manager,
                        modules,
                    );
                }

                Object.assign(currentModule, dto);

                return await repository.save(
                    currentModule,
                );
            },
        );
    }

    async remove(
        modulo: CourseModule,
    ): Promise<void> {
        await this.dataSource.transaction(
            async (manager) => {
                const repository =
                    manager.getRepository(CourseModule);

                await this.lockCourse(
                    manager,
                    modulo.cursoId,
                );

                const currentModule =
                    await repository.findOne({
                        where: {
                            id: modulo.id,
                        },
                    });

                if (!currentModule) {
                    throw new NotFoundException(
                        'Módulo educativo no encontrado',
                    );
                }

                const lessonsResult = await repository
                    .createQueryBuilder('module')
                    .innerJoin('module.clases', 'lesson')
                    .where('module.id = :id', {
                        id: currentModule.id,
                    })
                    .select('COUNT(lesson.id)', 'total')
                    .getRawOne<{ total: string }>();

                if (
                    Number(lessonsResult?.total ?? 0) > 0
                ) {
                    throw new BadRequestException(
                        'No se puede eliminar un módulo que contiene clases',
                    );
                }

                const evaluationsResult = await repository
                    .createQueryBuilder('module')
                    .innerJoin(
                        'module.evaluaciones',
                        'evaluation',
                    )
                    .where('module.id = :id', {
                        id: currentModule.id,
                    })
                    .select(
                        'COUNT(evaluation.id)',
                        'total',
                    )
                    .getRawOne<{ total: string }>();

                if (
                    Number(
                        evaluationsResult?.total ?? 0,
                    ) > 0
                ) {
                    throw new BadRequestException(
                        'No se puede eliminar un módulo que contiene evaluaciones',
                    );
                }

                await repository.remove(currentModule);

                const remainingModules =
                    await repository.find({
                        where: {
                            cursoId: modulo.cursoId,
                        },
                        order: {
                            orden: 'ASC',
                            id: 'ASC',
                        },
                    });

                await this.reorderModules(
                    manager,
                    remainingModules,
                );
            },
        );
    }

    async countLessons(
        moduleId: string,
    ): Promise<number> {
        const result = await this.modulesRepository
            .createQueryBuilder('module')
            .innerJoin('module.clases', 'lesson')
            .where('module.id = :id', {
                id: moduleId,
            })
            .select('COUNT(lesson.id)', 'total')
            .getRawOne<{ total: string }>();

        return Number(result?.total ?? 0);
    }

    private async lockCourse(
        manager: EntityManager,
        courseId: string,
    ): Promise<void> {
        const course = await manager.findOne(Course, {
            where: {
                id: courseId,
            },
            lock: {
                mode: 'pessimistic_write',
            },
        });

        if (!course) {
            throw new NotFoundException(
                'Curso no encontrado',
            );
        }
    }

    private async reorderModules(
        manager: EntityManager,
        modules: CourseModule[],
    ): Promise<void> {
        if (modules.length === 0) {
            return;
        }

        const repository =
            manager.getRepository(CourseModule);

        const maxOrder = Math.max(
            ...modules.map((item) => item.orden),
            modules.length,
        );

        for (let i = 0; i < modules.length; i++) {
            await repository.update(
                modules[i].id,
                {
                    orden: maxOrder + i + 1,
                },
            );
        }

        for (let i = 0; i < modules.length; i++) {
            modules[i].orden = i + 1;

            await repository.update(
                modules[i].id,
                {
                    orden: modules[i].orden,
                },
            );
        }
    }
}
