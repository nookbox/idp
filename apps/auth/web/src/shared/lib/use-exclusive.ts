'use client';

import { useCallback, useRef, useState } from 'react';

/**
 * 한 폼 안의 요청을 한 번에 하나만 돌린다 (예: [확인] 과 [재전송]).
 * 확인 중에 재전송이 나가면 서버가 코드를 바꿔 진행 중인 확인이 실패하기 때문.
 * ref 로 막아야 같은 렌더 안의 연속 클릭도 걸러진다 (state 는 다음 렌더에야 반영).
 */
export function useExclusive() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);

  const run = useCallback(async (task: () => Promise<void>) => {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await task();
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }, []);

  return { busy, run };
}
