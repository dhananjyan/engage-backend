import { Processor, WorkerHost } from '@nestjs/bullmq';
import { Job } from 'bullmq';
import { PrismaService } from './prisma.service';
import { CommonLogger, RequestContextStore } from '@engage-backend/common';
import csv from 'csv-parser';
import { Readable } from 'stream';
import { IngestionService } from './ingestion.service';

@Processor('csv-import-queue')
export class CsvImportProcessor extends WorkerHost {
  constructor(
    private readonly prisma: PrismaService,
    private readonly logger: CommonLogger,
    private readonly contextStore: RequestContextStore,
    private readonly ingestionService: IngestionService,
  ) {
    super();
  }

  async process(job: Job<any, any, string>): Promise<any> {
    const { importJobId, tenantId, csvContent, requestId, timestamp } = job.data;

    return this.contextStore.run({ requestId, timestamp, tenantId }, async () => {
      this.logger.customLog(
        'info',
        'ingestion-service',
        'CsvImportProcessor.process',
        `Starting CSV import job: ${importJobId}`
      );

      await this.prisma.importJob.update({
        where: { id: importJobId },
        data: { status: 'processing' },
      });

      const rows: any[] = [];
      const failures: any[] = [];
      let totalRows = 0;
      let processedRows = 0;

      try {
        if (!csvContent) {
          throw new Error('CSV content is empty or null');
        }
        const stream = Readable.from([csvContent]).pipe(csv());
        for await (const row of stream) {
          totalRows++;
          rows.push(row);
        }

        for (let i = 0; i < rows.length; i++) {
          const row = rows[i];
          const rowNum = i + 1;
          try {
            const { userId, type, key, value, properties } = row;
            if (!userId) {
              throw new Error("Missing required field: 'userId'");
            }
            if (!type) {
              throw new Error("Missing required field: 'type' ('event' | 'attribute')");
            }
            if (!key) {
              throw new Error("Missing required field: 'key' (eventName or attribute key)");
            }

            if (type === 'event') {
              let parsedProps = {};
              if (properties) {
                try {
                  parsedProps = JSON.parse(properties);
                } catch {
                  parsedProps = { rawValue: properties };
                }
              }
              // await this.ingestionService.ensureProfileExists(tenantId, userId);
              await this.prisma.event.create({
                data: {
                  tenantId,
                  userId,
                  eventName: key,
                  source: 'csv_import',
                  occurredAt: row.occurredAt ? new Date(row.occurredAt) : new Date(),
                  properties: parsedProps,
                },
              });
            } else if (type === 'attribute') {
              // await this.ingestionService.ensureProfileExists(tenantId, userId, { [key]: value });
              await this.prisma.attribute.upsert({
                where: {
                  tenantId_userId_key: {
                    tenantId,
                    userId,
                    key,
                  },
                },
                create: {
                  tenantId,
                  userId,
                  key,
                  value: value || null,
                },
                update: {
                  value: value || null,
                },
              });
            } else {
              throw new Error(`Invalid type '${type}': must be 'event' or 'attribute'`);
            }

            processedRows++;
          } catch (rowErr: any) {
            failures.push({
              row: rowNum,
              reason: rowErr.message,
            });
          }
        }

        await this.prisma.importJob.update({
          where: { id: importJobId },
          data: {
            status: failures.length === totalRows ? 'failed' : 'completed',
            totalRows,
            processedRows,
            errorSummary: {
              failed_rows_count: failures.length,
              failures,
            },
          },
        });

        this.logger.customLog(
          'info',
          'ingestion-service',
          'CsvImportProcessor.process',
          `CSV import completed: ${processedRows}/${totalRows} rows succeeded`
        );
      } catch (err: any) {
        await this.prisma.importJob.update({
          where: { id: importJobId },
          data: {
            status: 'failed',
            errorSummary: {
              failed_rows_count: totalRows,
              failures: [{ row: 0, reason: `Fatal parse error: ${err.message}` }],
            },
          },
        });
        this.logger.customLog(
          'error',
          'ingestion-service',
          'CsvImportProcessor.process',
          `CSV import fatal error: ${err.message}`,
          { stack: err.stack }
        );
      }
    });
  }
}
