export type SecretScope = 'GLOBAL' | 'HOSTEL';

export type GlobalSecretKind =
  | 'PLATFORM_CONTROL_DB_URL'
  | 'GOOGLE_OAUTH'
  | 'WHATSAPP_BUSINESS'
  | 'CLOUDFLARE_R2'
  | 'RAZORPAY_PLATFORM_BILLING'
  | 'GEMINI_AI';

export type HostelSecretKind =
  | 'NEON_DATABASE_URL'
  | 'RAZORPAY_STUDENT_FEES'
  | 'RESEND';

export interface NeonDatabaseSecretPayload {
  connectionUrl: string;
}

export interface RazorpaySecretPayload {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
}

export interface ResendSecretPayload {
  apiKey: string;
  fromEmail: string;
}

export interface GoogleOAuthSecretPayload {
  clientId: string;
  clientSecret: string;
}

export interface WhatsAppBusinessSecretPayload {
  accessToken: string;
  phoneNumberId: string;
  businessAccountId: string;
}

export interface CloudflareR2SecretPayload {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
}

export interface GeminiSecretPayload {
  apiKey: string;
}

export interface GlobalSecretValueMap {
  PLATFORM_CONTROL_DB_URL: NeonDatabaseSecretPayload;
  GOOGLE_OAUTH: GoogleOAuthSecretPayload;
  WHATSAPP_BUSINESS: WhatsAppBusinessSecretPayload;
  CLOUDFLARE_R2: CloudflareR2SecretPayload;
  RAZORPAY_PLATFORM_BILLING: RazorpaySecretPayload;
  GEMINI_AI: GeminiSecretPayload;
}

export interface HostelSecretValueMap {
  NEON_DATABASE_URL: NeonDatabaseSecretPayload;
  RAZORPAY_STUDENT_FEES: RazorpaySecretPayload;
  RESEND: ResendSecretPayload;
}

export interface GlobalSecretRef<K extends GlobalSecretKind = GlobalSecretKind> {
  readonly scope: 'GLOBAL';
  readonly kind: K;
  readonly referenceKey: string;
}

export interface HostelSecretRef<K extends HostelSecretKind = HostelSecretKind> {
  readonly scope: 'HOSTEL';
  readonly hostelId: string;
  readonly kind: K;
  readonly referenceKey: string;
  readonly encryptedEnvelope?: string | null;
  readonly keyVersion?: string | null;
}

export type AnySecretRef = GlobalSecretRef | HostelSecretRef;
