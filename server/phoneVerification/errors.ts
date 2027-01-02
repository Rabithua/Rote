export type PhoneVerificationErrorCode =
  | 'phone_verification_disabled'
  | 'phone_verification_required'
  | 'phone_verification_invalid_token'
  | 'phone_number_invalid'
  | 'phone_already_registered'
  | 'phone_already_bound_to_self'
  | 'phone_user_not_found'
  | 'phone_username_unavailable'
  | 'phone_carrier_verify_failed'
  | 'phone_carrier_unavailable'
  | 'phone_sms_send_failed'
  | 'phone_sms_code_invalid'
  | 'phone_rate_limited'
  | 'bot_login_not_allowed';

export class PhoneVerificationError extends Error {
  readonly code: PhoneVerificationErrorCode;
  readonly status: 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503;

  constructor(
    code: PhoneVerificationErrorCode,
    message: string,
    status: 400 | 401 | 403 | 404 | 409 | 429 | 502 | 503 = 400
  ) {
    super(message);
    this.name = 'PhoneVerificationError';
    this.code = code;
    this.status = status;
  }
}
