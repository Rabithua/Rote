// 公共错误类型和共享导入
export const DATABASE_ERROR_CODES = {
  usernameAlreadyExists: 'USERNAME_ALREADY_EXISTS',
  invalidAttachment: 'INVALID_ATTACHMENT',
  attachmentUrlMismatch: 'ATTACHMENT_URL_MISMATCH',
} as const;

export type DatabaseErrorCode = (typeof DATABASE_ERROR_CODES)[keyof typeof DATABASE_ERROR_CODES];

export class DatabaseError extends Error {
  constructor(
    message: string,
    public originalError?: any,
    public readonly code?: DatabaseErrorCode
  ) {
    super(message);
    this.name = 'DatabaseError';
  }
}
