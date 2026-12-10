export interface PasswordResetPayload {
  userName: string;
  resetUrl: string;
  expiresInMinutes: number;
}
