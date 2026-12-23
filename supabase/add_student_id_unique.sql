-- 학번 중복 제출을 DB에서도 차단합니다. (운영 DB에 1회 실행)

-- 1단계: 먼저 이 조회만 실행하세요. 결과가 있으면 중복을 정리한 뒤 2단계로 넘어가세요.
SELECT lower(student_id) AS student_id, count(*) AS submissions
FROM public.petitions
GROUP BY lower(student_id)
HAVING count(*) > 1;

-- 2단계: 중복이 없을 때 실행하세요. (중복이 있으면 오류가 나며 데이터는 바뀌지 않습니다)
CREATE UNIQUE INDEX IF NOT EXISTS idx_petitions_student_id_unique
  ON public.petitions (lower(student_id));
