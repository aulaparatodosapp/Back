import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ConflictException,
  Logger,
} from '@nestjs/common';

import { Course } from './entities/course.entity';

import {
  CreateCourseDto,
  UpdateCourseDto,
  FilterCoursesDto,
  FilterAdminCoursesDto,
  UpdateCourseActiveStatusDto,
} from './dto/courses.dto';

import {
  CoursesRepository,
  CourseUpdateData,
} from './courses.repository';

import { CategoriesService } from '../categories/categories.service';
import { CloudinaryService } from '../cloudinary/cloudinary.service';

@Injectable()
export class CoursesService {
  private readonly logger = new Logger(CoursesService.name);

  constructor(
    private readonly coursesRepository: CoursesRepository,
    private readonly categoriesService: CategoriesService,
    private readonly cloudinaryService: CloudinaryService,
  ) {}

  // Listado público de cursos activos
  async findAll(filters: FilterCoursesDto) {
    const {
      page,
      limit,
      categoryId,
      modalidad,
      nivel,
      search,
    } = filters;

    const [courses, total] =
      await this.coursesRepository.findAll(
        page,
        limit,
        categoryId,
        modalidad,
        nivel,
        search,
        true,
      );

    return {
      data: courses,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Listado administrativo de cursos
  async findAllAdmin(filters: FilterAdminCoursesDto) {
    const {
      page,
      limit,
      categoryId,
      modalidad,
      nivel,
      search,
      activo,
    } = filters;

    const [courses, total] =
      await this.coursesRepository.findAll(
        page,
        limit,
        categoryId,
        modalidad,
        nivel,
        search,
        activo,
      );

    return {
      data: courses,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  // Buscar un curso activo
  async findOne(id: string): Promise<Course> {
    const course = await this.coursesRepository.findOne(id);

    if (!course) {
      throw new NotFoundException('Curso no encontrado');
    }

    return course;
  }

  // Buscar un curso independientemente de su estado
  async findOneAdmin(id: string): Promise<Course> {
    const course =
      await this.coursesRepository.findOneAdmin(id);

    if (!course) {
      throw new NotFoundException('Curso no encontrado');
    }

    return course;
  }

  // Crear un curso inactivo
  async create(createCourseDto: CreateCourseDto): Promise<Course> {
    const {
      categoryId,
      titulo,
      descripcion,
      descripcionDetallada,
      nivel,
      objetivos,
      requisitos,
      duracionHoras,
      modalidad,
      cuposDisponibles,
    } = createCourseDto;

    const category =
      await this.categoriesService.findOne(categoryId);

    return this.coursesRepository.create({
      titulo,
      descripcion,
      descripcionDetallada,
      nivel,
      objetivos,
      requisitos,
      duracionHoras,
      modalidad,
      cuposDisponibles,
      category,
      activo: false,
      imagenUrl: null,
      imagenPublicId: null,
    });
  }

  // Editar un curso activo o inactivo
  async update(
    id: string,
    updateCourseDto: UpdateCourseDto,
  ): Promise<Course> {
    const course = await this.findOneAdmin(id);

    const {
      categoryId,
      titulo,
      descripcion,
      descripcionDetallada,
      nivel,
      objetivos,
      requisitos,
      duracionHoras,
      modalidad,
      cuposDisponibles,
    } = updateCourseDto;

    const courseData: CourseUpdateData = {};

    // Actualizar únicamente los campos recibidos
    if (titulo !== undefined) {
      courseData.titulo = titulo;
    }

    if (descripcion !== undefined) {
      courseData.descripcion = descripcion;
    }

    if (descripcionDetallada !== undefined) {
      courseData.descripcionDetallada = descripcionDetallada;
    }

    if (nivel !== undefined) {
      courseData.nivel = nivel;
    }

    if (objetivos !== undefined) {
      courseData.objetivos = objetivos;
    }

    if (requisitos !== undefined) {
      courseData.requisitos = requisitos;
    }

    if (duracionHoras !== undefined) {
      courseData.duracionHoras = duracionHoras;
    }

    if (modalidad !== undefined) {
      courseData.modalidad = modalidad;
    }

    if (cuposDisponibles !== undefined) {
      courseData.cuposDisponibles = cuposDisponibles;
    }

    // Validar la categoría si se solicita modificarla
    if (categoryId !== undefined) {
      courseData.category =
        await this.categoriesService.findOne(categoryId);
    }

    // Evitar una actualización vacía
    if (Object.keys(courseData).length === 0) {
      return course;
    }

    const updated = await this.coursesRepository.update(
      id,
      courseData,
    );

    if (!updated) {
      throw new NotFoundException('Curso no encontrado');
    }

    return this.findOneAdmin(id);
  }

  // Activar o desactivar un curso
  async updateStatus(
    id: string,
    updateCourseStatusDto: UpdateCourseActiveStatusDto,
  ): Promise<Course> {
    await this.findOneAdmin(id);

    const updated = await this.coursesRepository.update(
      id,
      {
        activo: updateCourseStatusDto.activo,
      },
    );

    if (!updated) {
      throw new NotFoundException('Curso no encontrado');
    }

    return this.findOneAdmin(id);
  }

  // Desactivación lógica del curso
  async remove(id: string): Promise<{ id: string }> {
    const course = await this.updateStatus(id, {
      activo: false,
    });

    return { id: course.id };
  }

  // Subir o reemplazar la imagen de un curso
  async uploadCourseImage(
    id: string,
    file: Express.Multer.File,
  ): Promise<Course> {
    const course = await this.findOneAdmin(id);

    if (!file || !file.buffer?.length) {
      throw new BadRequestException(
        'Debes proporcionar una imagen',
      );
    }

    const previousPublicId = course.imagenPublicId;

    // Subir la nueva imagen a Cloudinary
    const uploadedImage =
      await this.cloudinaryService.uploadImage(
        file,
        'aulaparatodos/courses',
      );

    let updated: boolean;

    try {
      // Guardar la nueva URL y su identificador
      updated = await this.coursesRepository.updateImage(
        id,
        uploadedImage.secure_url,
        uploadedImage.public_id,
        previousPublicId,
      );
    } catch (error) {
      // El resultado de la escritura podría ser incierto
      // si se perdió la conexión con PostgreSQL.
      this.logger.error(
        `No se pudo confirmar la actualización de la imagen del curso ${id}. Recurso: ${uploadedImage.public_id}`,
      );

      throw error;
    }

    if (!updated) {
      // Otra operación modificó la imagen del curso
      await this.cleanupImage(uploadedImage.public_id);

      throw new ConflictException(
        'La imagen del curso fue modificada por otra operación. Intenta nuevamente',
      );
    }

    // Eliminar la imagen anterior después de actualizar la BD
    if (
      previousPublicId &&
      previousPublicId !== uploadedImage.public_id
    ) {
      await this.cleanupImage(previousPublicId);
    }

    return this.findOneAdmin(id);
  }

  // Eliminar la imagen de un curso
  async deleteCourseImage(id: string): Promise<Course> {
    const course = await this.findOneAdmin(id);

    if (!course.imagenUrl && !course.imagenPublicId) {
      return course;
    }

    const previousPublicId = course.imagenPublicId;

    // Quitar la referencia de la imagen en PostgreSQL
    const updated =
      await this.coursesRepository.updateImage(
        id,
        null,
        null,
        previousPublicId,
      );

    if (!updated) {
      throw new ConflictException(
        'La imagen del curso fue modificada por otra operación. Intenta nuevamente',
      );
    }

    // Eliminar el archivo de Cloudinary
    if (previousPublicId) {
      await this.cleanupImage(previousPublicId);
    }

    return this.findOneAdmin(id);
  }

  // Limpiar recursos de Cloudinary sin afectar
  // una actualización ya confirmada en PostgreSQL
  private async cleanupImage(publicId: string): Promise<void> {
    try {
      await this.cloudinaryService.deleteImage(publicId);
    } catch {
      this.logger.warn(
        `No se pudo eliminar el recurso de Cloudinary: ${publicId}`,
      );
    }
  }
}



