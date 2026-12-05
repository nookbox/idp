import { SetMetadata } from '@nestjs/common';

export const THROTTLE_BUCKET = 'throttle-bucket';

// 여러 핸들러가 IP 별 한도를 같이 쓰게 묶는다 (기본은 핸들러마다 따로 센다).
// 예: 가입·재전송이 둘 다 메일을 보내니 "IP 별 분당 5회" 를 합쳐서 센다
export const ThrottleBucket = (bucket: string) =>
  SetMetadata(THROTTLE_BUCKET, bucket);
