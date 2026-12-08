import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';

export interface CertificatePdfData {
  studentName: string;
  courseTitle: string;
  courseHours: number;
  approvedAt: Date;
  certificateCode: string;
  finalScore?: number | null;
}

@Injectable()
export class CertificatePdfService {
  async generatePdf(data: CertificatePdfData): Promise<Buffer> {
    return await new Promise<Buffer>((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        layout: 'landscape',
        margin: 50,
      });

      const chunks: Buffer[] = [];
      doc.on('data', (chunk: Buffer) => chunks.push(chunk));
      doc.on('end', () => resolve(Buffer.concat(chunks)));
      doc.on('error', (error: Error) => reject(error));

      const pageWidth = doc.page.width;
      const pageHeight = doc.page.height;

      // Fondo claro sutil
      doc.rect(0, 0, pageWidth, pageHeight).fill('#F8FAFC');

      // Marco exterior e interior
      doc
        .lineWidth(4)
        .strokeColor('#1E3A8A')
        .rect(28, 28, pageWidth - 56, pageHeight - 56)
        .stroke();

      doc
        .lineWidth(1.5)
        .strokeColor('#0D9488')
        .rect(40, 40, pageWidth - 80, pageHeight - 80)
        .stroke();

      // Encabezado institucional
      doc
        .fillColor('#1E3A8A')
        .font('Helvetica-Bold')
        .fontSize(16)
        .text('ONG AULA PARA TODOS', 0, 75, { align: 'center' });

      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(34)
        .text('CERTIFICADO DE APROBACIÓN', 0, 112, { align: 'center' });

      // Línea decorativa
      doc
        .moveTo(pageWidth / 2 - 140, 162)
        .lineTo(pageWidth / 2 + 140, 162)
        .lineWidth(2)
        .strokeColor('#0D9488')
        .stroke();

      // Cuerpo del certificado
      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(15)
        .text('Se certifica que', 0, 190, { align: 'center' });

      doc
        .fillColor('#1E3A8A')
        .font('Helvetica-Bold')
        .fontSize(30)
        .text(data.studentName, 60, 222, {
          align: 'center',
          width: pageWidth - 120,
        });

      doc
        .fillColor('#475569')
        .font('Helvetica')
        .fontSize(15)
        .text(
          'ha completado y aprobado satisfactoriamente el curso',
          0,
          272,
          { align: 'center' },
        );

      doc
        .fillColor('#0F172A')
        .font('Helvetica-Bold')
        .fontSize(24)
        .text(data.courseTitle, 70, 304, {
          align: 'center',
          width: pageWidth - 140,
        });

      const formattedDate = new Intl.DateTimeFormat('es-AR', {
        day: '2-digit',
        month: 'long',
        year: 'numeric',
      }).format(data.approvedAt);

      const detailsParts = [
        `Carga horaria: ${data.courseHours} horas`,
        `Fecha de aprobación: ${formattedDate}`,
      ];

      if (data.finalScore !== undefined && data.finalScore !== null) {
        detailsParts.push(`Calificación final: ${Number(data.finalScore)}/100`);
      }

      doc
        .fillColor('#334155')
        .font('Helvetica')
        .fontSize(13)
        .text(detailsParts.join('   •   '), 60, 365, {
          align: 'center',
          width: pageWidth - 120,
        });

      // Firma
      const signatureY = pageHeight - 130;
      doc
        .moveTo(pageWidth / 2 - 110, signatureY)
        .lineTo(pageWidth / 2 + 110, signatureY)
        .lineWidth(1)
        .strokeColor('#64748B')
        .stroke();

      doc
        .fillColor('#334155')
        .font('Helvetica-Bold')
        .fontSize(12)
        .text('Dirección Académica', 0, signatureY + 8, { align: 'center' });

      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(11)
        .text('Aula Para Todos', 0, signatureY + 24, { align: 'center' });

      // Código de verificación
      doc
        .fillColor('#64748B')
        .font('Helvetica')
        .fontSize(10)
        .text(
          `Código de verificación: ${data.certificateCode}`,
          60,
          pageHeight - 66,
          { align: 'right', width: pageWidth - 120 },
        );

      doc.end();
    });
  }
}
