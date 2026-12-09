interface SourceMetadataBase {
  schemaVersion: 1;
  sourceRevision: string;
  gitCommit: string;
  application: string;
  environment: string;
  runtimeVersion: string;
  appVersion: string;
  toolchain: {
    bun: string;
    node: string;
    expo: string;
    reactNative: string;
    expoUpdates: string;
  };
  publicConfigDigest: string;
}

export interface AndroidSourceMetadata extends SourceMetadataBase {
  platform: 'android';
  nativeVersionCode: number;
}

/** `nativeBuildNumber` is `CFBundleVersion`, which Apple allows to be dotted. */
export interface IosSourceMetadata extends SourceMetadataBase {
  platform: 'ios';
  nativeBuildNumber: string;
}

export type SourceMetadata = AndroidSourceMetadata | IosSourceMetadata;
