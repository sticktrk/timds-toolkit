/** Credentials are stored outside the workspace and selected by host origin. */
export interface CredentialOptions {
  credentialsPath?: string;
  lockTimeoutMs?: number;
  signal?: AbortSignal;
}

export interface TokenOptions extends CredentialOptions {
  token?: string;
  rejectedToken?: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
}

export interface SavedCredential {
  accessToken: string;
  savedAt?: string;
  oauth?: {
    issuer: string;
    tokenEndpoint: string;
    clientId: string;
    resource: string;
    scopes?: string[];
    refreshToken: string | null;
    expiresAt: string | null;
  };
}

export interface Credentials {
  filePath: string;
  schemaVersion: 1;
  defaultPortal?: string;
  portals: Record<string, SavedCredential>;
}

export interface DeviceAuthorization {
  flow?: undefined;
  deviceCode: string;
  userCode: string;
  verificationUrl: string;
  expiresIn?: number;
  pollInterval?: number;
}

export interface OAuthAuthorization {
  flow: "oauth";
  userCode?: undefined;
  verificationUrl: string;
  redirectUri: string;
}

export interface DeviceLoginOptions extends CredentialOptions {
  clientName?: string;
  fetchImpl?: typeof fetch;
  sleep?: (milliseconds: number) => Promise<void>;
  pollImmediately?: boolean;
  onAuthorization?: (authorization: DeviceAuthorization) => void;
}

export interface HostLoginOptions extends Omit<DeviceLoginOptions, "onAuthorization"> {
  flow?: "auto" | "oauth" | "device";
  clientId?: string;
  scopes?: string[];
  now?: () => number;
  timeoutMs?: number;
  openBrowser?: boolean | ((url: string) => void | Promise<void>);
  onAuthorization?: (authorization: DeviceAuthorization | OAuthAuthorization) => void | Promise<void>;
}

export type SavedPortal = { filePath: string; portal: string };
export type DeviceLogin = SavedPortal & { flow?: undefined; expiresAt: string | null; userCode: string };
export type OAuthLogin = SavedPortal & { expiresAt: string | null; flow: "oauth" };

export function cleanPortalUrl(value?: string | URL): string;
export function credentialsPath(options?: CredentialOptions): string;
export function readCredentials(options?: CredentialOptions): Promise<Credentials>;
export function saveAccessToken(portalUrl: string, accessToken: string, options?: CredentialOptions): Promise<SavedPortal>;
export function removeAccessToken(portalUrl: string, options?: CredentialOptions): Promise<SavedPortal & { removed: boolean }>;
/** Resolves to an empty string when the host has no credential. */
export function resolveAccessToken(portalUrl: string, options?: TokenOptions): Promise<string>;
export function beginDeviceAuthorization(portalUrl: string, options?: DeviceLoginOptions): Promise<DeviceAuthorization>;
export function pollDeviceAuthorization(portalUrl: string, authorization: DeviceAuthorization, options?: DeviceLoginOptions): Promise<{ accessToken: string; expiresAt?: string | null }>;
export function loginWithDevice(portalUrl: string, options?: DeviceLoginOptions): Promise<DeviceLogin>;
export function loginWithHost(portalUrl: string, options: Omit<HostLoginOptions, "onAuthorization"> & {
  flow: "oauth";
  onAuthorization?: (authorization: OAuthAuthorization) => void | Promise<void>;
}): Promise<OAuthLogin>;
export function loginWithHost(portalUrl: string, options: DeviceLoginOptions & { flow: "device" }): Promise<DeviceLogin>;
export function loginWithHost(portalUrl: string, options?: HostLoginOptions): Promise<DeviceLogin | OAuthLogin>;
export function savedPortalUrl(options?: CredentialOptions): Promise<string | null>;
export function selectSavedPortal(portalUrl: string, options?: CredentialOptions): Promise<void>;
