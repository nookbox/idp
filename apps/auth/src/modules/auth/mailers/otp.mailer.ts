import { type MailResult, sendOtpEmail } from '@/lib/mailer';
import { Injectable } from '@nestjs/common';

export type SendOtpParams = Parameters<typeof sendOtpEmail>[0];

// lib/mailer 의 OTP 발송을 Nest provider 로 감싼 것. e2e 에서 가짜로 바꿔 끼우려고 (진짜 메일 안 나가게, 코드 꺼내기)
@Injectable()
export class OtpMailer {
  send(params: SendOtpParams): Promise<MailResult> {
    return sendOtpEmail(params);
  }
}
