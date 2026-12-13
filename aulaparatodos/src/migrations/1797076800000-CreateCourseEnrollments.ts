import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCourseEnrollments1797076800000 implements MigrationInterface {
  name = 'CreateCourseEnrollments1797076800000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `CREATE TYPE "public"."course_enrollments_status_enum" AS ENUM('pending', 'approved', 'rejected', 'canceled')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."course_enrollments_coursestatus_enum" AS ENUM('in_progress', 'approved', 'failed')`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."module_accesses_status_enum" AS ENUM('pending', 'approved', 'rejected')`,
    );
    await queryRunner.query(
      `CREATE TABLE "course_enrollments" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "userId" uuid NOT NULL, "courseId" uuid NOT NULL, "status" "public"."course_enrollments_status_enum" NOT NULL DEFAULT 'pending', "courseStatus" "public"."course_enrollments_coursestatus_enum" NOT NULL DEFAULT 'in_progress', "finalScore" numeric(5,2), "certificateCode" character varying(64), "enrolledAt" TIMESTAMP NOT NULL DEFAULT now(), "approvedAt" TIMESTAMP, "certificateGeneratedAt" TIMESTAMP, "canceledAt" TIMESTAMP, "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_2d85e16f76340b5bd9cdf29cbd6" UNIQUE ("certificateCode"), CONSTRAINT "UQ_course_enrollments_user_course" UNIQUE ("userId", "courseId"), CONSTRAINT "PK_609f6e4f0fc9a6149a35211b380" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `CREATE TABLE "module_accesses" ("id" uuid NOT NULL DEFAULT uuid_generate_v4(), "enrollmentId" uuid NOT NULL, "userId" uuid NOT NULL, "moduleId" uuid NOT NULL, "status" "public"."module_accesses_status_enum" NOT NULL DEFAULT 'pending', "grantedBy" uuid, "grantedAt" TIMESTAMP, "createdAt" TIMESTAMP NOT NULL DEFAULT now(), "updatedAt" TIMESTAMP NOT NULL DEFAULT now(), CONSTRAINT "UQ_module_accesses_user_module" UNIQUE ("userId", "moduleId"), CONSTRAINT "PK_242ace75d13c3e46ca6b91f45ae" PRIMARY KEY ("id"))`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_enrollments" ADD CONSTRAINT "FK_ab72c7fa06784137e905f1f8b8e" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "course_enrollments" ADD CONSTRAINT "FK_d77e489db35c7d325700d799be6" FOREIGN KEY ("courseId") REFERENCES "courses"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "module_accesses" ADD CONSTRAINT "FK_cf74ac22bfb0da6365cd070d46b" FOREIGN KEY ("enrollmentId") REFERENCES "course_enrollments"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "module_accesses" ADD CONSTRAINT "FK_0f76b8352a1e9457206f890a0d9" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE`,
    );
    await queryRunner.query(
      `ALTER TABLE "module_accesses" ADD CONSTRAINT "FK_5e1cfb115ca374a70323013a3de" FOREIGN KEY ("moduleId") REFERENCES "course_modules"("id") ON DELETE CASCADE`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "module_accesses"`);
    await queryRunner.query(`DROP TABLE "course_enrollments"`);
    await queryRunner.query(`DROP TYPE "public"."module_accesses_status_enum"`);
    await queryRunner.query(
      `DROP TYPE "public"."course_enrollments_coursestatus_enum"`,
    );
    await queryRunner.query(
      `DROP TYPE "public"."course_enrollments_status_enum"`,
    );
  }
}
