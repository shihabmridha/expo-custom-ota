import type { SourceMetadata } from '@ota/types/source-metadata';
import { z } from 'zod';

export const sourceRevisionSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[\x21-\x7e]+$/);

const sourceMetadataBase = {
  schemaVersion: z.literal(1),
  sourceRevision: sourceRevisionSchema,
  gitCommit: z.string().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/),
  application: z.string().min(1).max(255),
  environment: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-z0-9_-]+$/),
  runtimeVersion: z.string().min(1).max(128),
  appVersion: z.string().min(1).max(80),
  toolchain: z
    .object({
      bun: z.string().min(1).max(64),
      node: z.string().min(1).max(64),
      expo: z.string().min(1).max(64),
      reactNative: z.string().min(1).max(64),
      expoUpdates: z.string().min(1).max(64),
    })
    .strict(),
  publicConfigDigest: z.string().regex(/^[a-f0-9]{64}$/),
};

export const sourceMetadataSchema = z
  .discriminatedUnion('platform', [
    z
      .object({
        ...sourceMetadataBase,
        platform: z.literal('android'),
        nativeVersionCode: z.number().int().positive(),
      })
      .strict(),
    z
      .object({
        ...sourceMetadataBase,
        platform: z.literal('ios'),
        nativeBuildNumber: z
          .string()
          .regex(/^\d+(?:\.\d+){0,2}$/)
          .max(32),
      })
      .strict(),
  ])
  .refine((value) => value.sourceRevision === `${value.appVersion}+${value.gitCommit}`, {
    message: 'sourceRevision must be appVersion+gitCommit',
  }) satisfies z.ZodType<SourceMetadata>;
