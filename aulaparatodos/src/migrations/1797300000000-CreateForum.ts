import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateForum1797300000000 implements MigrationInterface {
  name = 'CreateForum1797300000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TABLE "forum_threads" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "courseId" uuid NOT NULL, "lessonId" uuid, "authorId" uuid NOT NULL, "title" character varying(150) NOT NULL, "body" text NOT NULL, "pinned" boolean NOT NULL DEFAULT false, "closed" boolean NOT NULL DEFAULT false, "hidden" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), "lastActivityAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_38ce39ab347624dee46e0d11e95" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_forum_threads_course" ON "forum_threads" ("courseId", "lastActivityAt")`,
    );
    await queryRunner.query(
      `CREATE TABLE "forum_replies" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "threadId" uuid NOT NULL, "authorId" uuid NOT NULL, "body" text NOT NULL, "official" boolean NOT NULL DEFAULT false, "hidden" boolean NOT NULL DEFAULT false, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "PK_5ae886513e9828a592aefa1b7b9" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE INDEX "IDX_forum_replies_thread" ON "forum_replies" ("threadId")`,
    );
    await queryRunner.query(
      `ALTER TABLE "forum_threads" ADD CONSTRAINT "FK_128ae5cf3f52791b10f4136721a" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "forum_threads" ADD CONSTRAINT "FK_dbf886d79116aca651d3f681f31" FOREIGN KEY ("lessonId") REFERENCES "lessons"("id") ON DELETE SET NULL`,
    );
    await queryRunner.query(
      `ALTER TABLE "forum_threads" ADD CONSTRAINT "FK_c55e1280c6d85f9060cbfbd6385" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "forum_replies" ADD CONSTRAINT "FK_86f1de996d30d2e1f66d07f3467" FOREIGN KEY ("threadId") REFERENCES "forum_threads"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "forum_replies" ADD CONSTRAINT "FK_581a7ce93da15711b6429ed0d96" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE CASCADE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "forum_replies"`);
    await queryRunner.query(`DROP TABLE "forum_threads"`);
  }
}
