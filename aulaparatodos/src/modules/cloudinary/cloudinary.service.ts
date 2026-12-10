import {
  Injectable,
  Inject,
  BadGatewayException,
  Logger,
} from '@nestjs/common';

import {
  v2 as cloudinary,
  UploadApiResponse,
} from 'cloudinary';

@Injectable()
export class CloudinaryService {
  private readonly logger = new Logger(CloudinaryService.name);

  constructor(
    @Inject('CLOUDINARY')
    private readonly cloudinaryClient: typeof cloudinary,
  ) {}

  // Verificar conexión con Cloudinary
  async checkConnection(): Promise<boolean> {
    try {
      await this.cloudinaryClient.api.ping();

      return true;
    } catch {
      this.logger.error('Error de conexión con Cloudinary');

      throw new BadGatewayException(
        'No se pudo establecer conexión con Cloudinary',
      );
    }
  }

  // Subir una imagen
  async uploadImage(
    file: Express.Multer.File,
    folder: string,
  ): Promise<UploadApiResponse> {
    return new Promise((resolve, reject) => {
      const uploadStream =
        this.cloudinaryClient.uploader.upload_stream(
          {
            folder,
            resource_type: 'image',
            allowed_formats: ['jpg', 'jpeg', 'png', 'webp'],
            unique_filename: true,
            overwrite: false,
          },
          (error, result) => {
            if (error || !result) {
              this.logger.error(
                'Error al subir imagen a Cloudinary',
              );

              return reject(
                new BadGatewayException(
                  'No se pudo subir la imagen',
                ),
              );
            }

            resolve(result);
          },
        );

      uploadStream.end(file.buffer);
    });
  }

  // Eliminar una imagen
  async deleteImage(publicId: string): Promise<void> {
    try {
      const response =
        await this.cloudinaryClient.uploader.destroy(
          publicId,
          {
            resource_type: 'image',
            invalidate: true,
          },
        );

      if (
        response.result !== 'ok' &&
        response.result !== 'not found'
      ) {
        throw new Error('Eliminación no confirmada');
      }
    } catch {
      this.logger.error(
        'Error al eliminar imagen de Cloudinary',
      );

      throw new BadGatewayException(
        'No se pudo eliminar la imagen',
      );
    }
  }
}