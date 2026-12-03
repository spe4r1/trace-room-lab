# TraceRoom · 트레이스룸

동아리 웹 포털을 배포한 뒤 로그인 문의가 늘었다. 보안 헤더와 쿠키 설정도 바꾼 날이라면 **무엇이 개선됐고 무엇부터 확인해야 할까?** 트레이스룸은 같은 서비스의 배포 전후 기록을 비교해 이 질문에 답하는 브라우저 앱이다. 각 결과를 열면 두 관측값과 다음 조치를 나란히 볼 수 있다.

**과제 유형은 Workflow다.** 보안 검토는 세 역할이 맡고, 한국어 질문은 로컬 TF-IDF 검색기가 관련 결과에 연결한다. 브라우저에서 실행하며 API 키, 서버, 패키지 설치가 필요 없다.

[1분 시연 영상 보기 (MP4, 한국어 자막)](docs/TraceRoom-demo.mp4) — 예시 HAR 두 개로 로그인 페이지의 헤더 누락을 찾고, 별도 로그인 집계에서 실패율 변화를 확인하는 과정이다.

![첫 배포에서 로그인 실패율이 4%에서 24%로 오른 것을 확인한 실제 실행 화면](docs/first-review.png)

## 실행

1. GitHub의 **Code → Download ZIP**으로 소스 전체를 받아 압축을 푼다.
2. 폴더의 **index.html**을 Chrome 또는 Edge에서 연다. 첫 배포 예시가 자동으로 분석된다.
3. **로그인 실패가 늘었어?**를 누른 뒤 **후속 배포 비교**로 바꿔 같은 질문을 다시 누른다. 두 답변이 어떻게 달라지는지 확인한다.
4. 직접 실험하려면 **예시 JSON 저장**을 눌러 파일을 받고 집계값을 수정한 뒤 **JSON 불러오기**로 연다. **보고서 저장**을 누르면 현재 기록의 모든 점검 결과가 UTF-8 텍스트로 내려받아진다.

### 브라우저에서 저장한 HAR 두 개 비교하기

1. 자신의 서비스에서 Chrome 개발자 도구의 **Network** 탭을 열고 **Preserve log**를 켠다. 점검할 페이지들을 배포 전후에 각각 방문하고 두 기록을 **Export HAR (sanitized)**로 저장한다. [Chrome의 HAR 내보내기 안내](https://developer.chrome.com/docs/devtools/network/reference/#save-as-har)
2. TraceRoom의 **HAR 비교**에서 이전·현재 파일을 고른다. 파일당 최대 20 MiB다. 응답에 기록된 대표 세션 쿠키를 점검하려면 그 이름을 입력한다.
3. **두 기록 비교**를 누르면 공통 HTML 페이지를 모두 점검한다. 신규 문제가 가장 많은 페이지를 먼저 열고, 동률이면 현재 조치가 필요한 항목이 더 많은 페이지를 연다. 특정 페이지부터 보려면 비교 전에 쿼리까지 포함한 URL을 입력한다. 비교 후에도 **상세 점검 페이지**에서 전환할 수 있다.

수업에서는 [이전 HAR](examples/har/before.har)와 [현재 HAR](examples/har/after.har)를 고르고 쿠키 이름에 `session`을 입력한다. 직접 만든 가상 기록의 공통 페이지는 두 개다.

| 페이지 | 확인할 결과 |
| --- | --- |
| `/login` | 먼저 열리는 페이지다. 이전에 있던 `X-Content-Type-Options: nosniff`가 사라져 **신규 1건**이다. |
| `/club` | 두 헤더와 Secure 속성이 **개선 3건**이다. HttpOnly가 계속 빠져 **현재 조치 필요 1건**이다. |

상단에는 공통 페이지 수와 한쪽에만 기록된 페이지 수가 나온다. 한쪽에만 기록된 URL은 전후 판정에서 제외한다. 선택한 페이지의 집계·질문·JSON을 확인할 수 있고, **보고서 저장**은 공통 페이지 전체의 결과를 담는다. [시연 실행 화면](docs/har-import.png)

HAR 비교는 같은 URL의 상태 200인 GET HTML 응답을 사용한다. 파일에 MIME 유형이 비어 있으면 응답의 단일 `Content-Type` 헤더에서 문서 유형을 확인한다. 같은 문서가 반복되면 각 파일에서 마지막으로 기록된 일치 응답을 선택한다. 헤더 목록이 비었거나 대상 값이 비어 있거나 중복되면 해당 근거는 미수집으로 처리한다.

쿠키는 이름과 기록된 도메인·경로가 대응할 때 전후 속성을 비교한다. 범위가 달라지면 현재 속성만 판정한다. 두 파일 모두 범위 정보를 생략하면 같은 페이지의 단일 동명 쿠키를 기준으로 삼는다. 캡처 시각에 이미 만료된 쿠키는 활성 세션의 근거에서 제외한다. 민감 정보가 제거된 HAR에서는 쿠키 속성도 빠질 수 있다. 한 브라우저의 요청 기록에서 서비스 전체의 15분 로그인 실패율을 추정할 수 없어 이 항목은 보류한다.

페이지를 짝지을 때는 출처(프로토콜·호스트·포트), 경로, 쿼리가 모두 같은 URL을 사용하며 `#` 뒤의 프래그먼트는 무시한다. 화면 목록에는 번호·출처·경로를 표시한다. 쿼리만 다른 페이지는 별도 번호로 표시하며, 번호는 현재 HAR에서 해당 페이지가 처음 등장한 순서다. 전체 텍스트 보고서에서도 이 번호로 페이지를 구별한다. 저장 파일에는 페이지의 경로와 쿼리, 쿠키 이름과 값, 요청·응답 본문을 넣지 않는다. 선택한 페이지의 점검 JSON은 호스트명, 허용한 헤더의 판정용 값과 쿠키 플래그를 담으며 Codex 스킬로 다시 열 수 있다.

## 시스템 처리 흐름

```mermaid
flowchart TD
    A["배포 전후 JSON 또는 내장 예시"] --> B{"형식과 집계값이 유효한가?"}
    H1["저장한 HAR 두 개"] --> H2["공통 URL마다 전후 HTML 응답의 헤더와 쿠키 속성 추출"]
    H2 --> B
    B -->|오류| X["오류 표시 · 기존 결과 유지"]
    B -->|통과| C["워크플로가 점검 역할에 기록 전달"]
    C --> H["응답 헤더 검토"]
    C --> K["세션 쿠키 검토"]
    C --> L["인증 로그 검토"]
    H --> M["항목 ID별 이전·현재 근거와 상태 변화 집계"]
    K --> M
    L --> M
    M --> R["결과 화면 및 보고서"]
    Q["사용자 질문"] --> S["TF-IDF 유사도로 질문 의도 검색"]
    S --> E["관련 근거 선택 또는 검색 보류"]
    M --> E
    E --> R
```

### 각 에이전트가 확인하는 것

| 검토 역할 | 관측 항목 | 판단 기준 |
| --- | --- | --- |
| 응답 헤더 | MIME 형식 추측, 리퍼러 전송 | `X-Content-Type-Options`가 `nosniff`인지, `Referrer-Policy`가 프로젝트 허용 목록의 단일 값인지 확인한다. |
| 세션 쿠키 | 대표 세션 쿠키의 HttpOnly, Secure | 각 속성이 켜져 있는지 따로 확인한다. 세션 쿠키 값은 입력에서 제외한다. |
| 인증 로그 | 같은 길이의 15분 구간에 집계한 로그인 시도·실패 횟수 | 실패 5건 이상이면서 실패율 20% 이상이면 검토 대상으로 표시한다. 시도 0건이면 판단을 보류한다. |

로그인 임계값은 수업 시연용으로 정한 기준이다. 실패율이 올라도 오류 원인이나 침입 여부는 집계값만으로 확정할 수 없다. 리퍼러 허용 목록은 `no-referrer`, `same-origin`, `strict-origin`, `strict-origin-when-cross-origin`이다. 다섯 항목의 충족 여부는 이 프로젝트에서 정한 관측 범위에만 해당한다.

### 질문이 근거를 찾는 방식

검색기는 질문 예문과 입력을 두 글자·세 글자 단위로 나눠 TF-IDF 가중치를 계산한다. 코사인 유사도가 가장 높은 예문의 의도로 질문을 분류하고, 현재 보고서에서 해당하는 항목을 가져온다. 예를 들어 **무엇부터 고칠까?**는 현재 미충족 항목 목록에, **자바스크립트가 쿠키를 읽나요?**는 HttpOnly 항목에 연결된다. 유사도가 0.28 미만이면 근거를 찾지 못했다고 표시한다. 답변의 수치와 증거 ID는 선택한 기록에서 매번 다시 읽는다.

**전부 통과했어?**라고 물으면 현재 충족, 조치 필요, 판단 보류 건수를 보여준다. 일부 기록 누락 예시에서는 **5개 중 1개 충족, 조치 필요 0개, 판단 보류 4개**라고 답하고 보류된 네 항목의 근거를 보여준다.

점검 ID를 알면 **COOKIE-01과 HDR-02 근거**처럼 직접 물을 수 있다. 입력한 순서대로 해당 항목을 열거하고 기록에 없는 ID를 표시한다.

검색기는 소규모 예문을 사용하는 정보 검색 방식이다. 복합 질문은 한 가지 의도로 해석하며 새로운 표현은 잘못 분류할 수 있다. 결과 행에서 원래 관측값을 확인할 수 있다.

## 직접 넣을 데이터

같은 서비스에서 수집한 두 기록을 `baseline`과 `current`에 넣는다. 아래 예시는 쿠키 설정을 비교하는 데 필요한 최소 입력이다. 나머지 관측 항목은 화면에 **판단 보류**로 표시된다.

```json
{
  "service": "동아리 포털",
  "baseline": { "sessionCookie": { "httpOnly": false } },
  "current": { "sessionCookie": { "httpOnly": true } }
}
```

- **헤더**에서 키를 생략하면 미수집, 값을 `null`로 명시하면 수집 당시 미설정이다. **쿠키**는 `true` 또는 `false`가 관측값이고 `null`이나 생략은 미수집이다.
- **인증 집계**를 포함할 때는 `auth15m.attempts`와 `auth15m.failures`에 0 이상의 정수를 넣는다. 동일한 서비스와 접속 범위에서 각각 15분을 관측해야 두 비율을 비교할 수 있다.
- 파일 크기 상한은 64 KiB다. 앱은 허용 필드만 읽으며 브라우저 메모리에서 처리한다. 파일을 공유할 때 서비스 이름과 헤더 값에는 공개 가능한 정보만 넣는다.

## 실행 결과

| 시연 기록 | 이전 조치 필요 | 현재 조치 필요 | 개선 | 신규 | 현재 판단 보류 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 첫 배포 비교 | 4 | 2 | 3 | 1 | 0 |
| 후속 배포 비교 | 2 | 0 | 2 | 0 | 0 |
| 일부 기록 누락 | 4 | 0 | 1 | 0 | 4 |

첫 배포에서는 두 헤더와 Secure 속성이 개선됐지만 HttpOnly가 계속 빠져 있다. 같은 시간 동안 로그인 실패는 50회 중 2회에서 12회로 늘었다. 실패율은 4%에서 24%로 **20%p 상승**했다. 후속 배포에서는 HttpOnly가 설정되고 실패율이 5%로 내려갔다. 일부 기록 누락 예시는 ‘조치 필요 0건’과 ‘모든 점검 통과’가 다른 상황을 보여준다. 세 시나리오 모두 직접 만든 가상 데이터다.

![후속 배포에서 미충족 항목이 0건이 되고 로그인 실패율이 19%p 내려간 실제 실행 화면](docs/follow-up.png)

## 기술과 검증

| 파일 | 역할 |
| --- | --- |
| `index.html`, `style.css`, `app.js` | HTML, CSS, 브라우저 JavaScript로 결과 필터, 전후 근거, 로컬 파일 입력과 보고서 다운로드 구현 |
| `engine.js` | 입력 검증, 역할별 규칙 실행, 상태 전이와 우선순위 집계 |
| `har.js` | 두 HAR에서 같은 HTML 페이지를 찾아 점검에 필요한 관측값만 추출 |
| `retrieval.js` | 문자 단위 TF-IDF와 코사인 유사도로 질문을 보고서에 연결 |
| `examples.js` | 첫 배포, 후속 배포, 기록 누락 예시 |
| `tests/workflow.test.js` | Node.js 내장 테스트 러너로 상태 전이, 임계값, 누락, 잘못된 입력, 검색을 검증 |

테스트는 Node.js 22 이상에서 저장소 루트에서 실행한다.

```sh
node --test
```

## Codex에서 같은 기록 검토하기

저장소를 Codex 프로젝트로 열고 아래처럼 요청한다. 브라우저는 JavaScript로 점검을 실행하고, Codex는 저장소에 포함된 [trace-room-review 스킬](.agents/skills/trace-room-review/SKILL.md)을 읽어 같은 엔진의 출력을 설명한다. Codex에서 이 스킬을 실행할 때는 Node.js 22 이상이 필요하다.

```text
$trace-room-review 첫 배포 예시에서 로그인 실패가 얼마나 늘었는지 근거와 함께 알려줘.
$trace-room-review 일부 기록 누락 예시에서 조치 필요가 0건인 이유를 설명해 줘.
```

첫 요청에서 확인할 근거는 `AUTH-01`의 2/50회 → 12/50회, **20%p 상승**이다. 두 번째 요청에서는 한 항목만 충족을 확인했고 **네 항목은 판단 보류**다. CLI로 같은 결과를 확인하려면 저장소 루트에서 `node .agents/skills/trace-room-review/scripts/review.cjs --demo partial`을 실행한다.

### 기존 에이전트의 스킬에서 가져온 설계

| 살펴본 원본 | 원본에서 확인한 설계 | TraceRoom에 적용한 결정 |
| --- | --- | --- |
| [PentestGPT에 포함된 triage](https://github.com/GreyDGL/PentestGPT/blob/e8b1bb77d1ac00329675cec3b060aba971ec1ac8/.agents/skills/triage/SKILL.md#L24-L45) | 이슈의 종류와 진행 상태를 따로 기록하며, 정보 부족도 하나의 상태로 둔다. | 어떤 항목인지는 점검 ID로, 판정 가능 여부는 상태로 전달한다. 이전 기록 부족과 현재 기록 부족을 구분한다. |
| [PentestGPT에 포함된 handoff](https://github.com/GreyDGL/PentestGPT/blob/e8b1bb77d1ac00329675cec3b060aba971ec1ac8/.agents/skills/handoff/SKILL.md#L8-L16) | 다음 담당자가 이미 있는 산출물을 찾아갈 수 있게 참조를 남기고, 그 사람이 이어서 할 일에 맞춰 인계한다. | 질문에 해당하는 ID와 전후 관측값을 함께 제시해 발표자도 화면에서 같은 근거를 찾을 수 있게 한다. |
| [Strix의 수정 검토 스킬](https://github.com/usestrix/strix/blob/e458d8a76152c34f35965326cf484f7803be923f/skills/fix-security-vulnerabilities-with-strix/SKILL.md#L75-L77) | 최종 보고에서 발견 항목마다 수정 내용과 검증 결과를 연결한다. | 같은 ID의 이전 미충족과 현재 충족을 둘 다 확인했을 때 ‘개선’으로 보고한다. |
| [PentAGI의 보고 역할 템플릿](https://github.com/vxcontrol/pentagi/blob/cffed9485aa1cca70762cd08a57ac62a80406258/backend/pkg/templates/prompts/reporter.tmpl#L23-L36) | 보고 담당이 하위 작업의 결과와 남은 작업을 읽고 완료 주장에 근거가 있는지 확인한다. | 전체 요약에 조치 필요와 판단 보류 건수를 함께 적어, 자료가 없는 항목도 드러낸다. |

PentestGPT에서 확인한 두 파일은 프로젝트 유지보수용이며 원출처는 `mattpocock/skills`다. PentAGI의 해당 커밋에는 `SKILL.md`가 없어 보고 역할의 템플릿을 비교했다. 위 원본은 설계 참고 자료이며, TraceRoom의 스킬과 실행 코드는 이 저장소에서 작성했다. [PentestGPT 출처 기록](https://github.com/GreyDGL/PentestGPT/blob/e8b1bb77d1ac00329675cec3b060aba971ec1ac8/skills-lock.json)

## 5분 발표 순서

[수업 발표용 PowerPoint 내려받기](docs/TraceRoom-5min.pptx). 표지 포함 7장, 영상 포함 5분 구성이다. PowerPoint 슬라이드 쇼에서 4번째 장을 열면 파일에 내장된 60초 시연이 자동 재생된다. 5번째 장과 6번째 장에서 페이지별 점검 결과와 로그인 실패율을 다시 볼 수 있다. 각 장의 발표자 노트에 시간과 대본이 있다.

![TraceRoom 발표 표지와 로그인 실패율 비교 슬라이드](docs/presentation-preview.png)

발표 자료는 SlidesCarnival의 무료 Clean Minimal 템플릿을 바탕으로 만들었다. 한글 글꼴과 앱의 보라색 강조색을 적용하고 실제 점검 화면과 시연 영상을 넣었다. [템플릿 원본](https://www.slidescarnival.com/template/viola-free-presentation-template/414/) · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

아래 순서는 영상 대신 앱으로 직접 시연할 때 사용할 수 있다.

| 시간 | 화면 | 설명할 내용 |
| --- | --- | --- |
| 0:00–0:40 | 첫 배포 비교 | “설정을 세 개 고쳤는데 로그인 문의가 늘었다. 무엇부터 확인할까?”로 시작한다. |
| 0:40–1:30 | README 흐름도 | 응답 헤더, 세션 쿠키, 인증 로그 담당이 어떤 기록을 받아 어떤 근거를 반환하는지 설명한다. |
| 1:30–2:40 | 조치 필요 필터 | 신규 로그인 실패율과 지속된 HttpOnly 미설정을 열고, 이전·현재 관측값을 비교한다. |
| 2:40–3:40 | 질문 검색과 후속 배포 | 같은 질문을 두 기록에 입력한다. 20%p 상승과 19%p 하락이 각각 어디서 나온 숫자인지 보여준다. |
| 3:40–4:30 | 일부 기록 누락 | 0회 시도에서 실패율을 계산할 수 없는 이유를 설명한다. |
| 4:30–5:00 | 보고서 저장 | 내려받은 보고서에서 근거 ID와 다음 조치를 보여주고, 판단 범위를 다섯 항목으로 정한 이유를 설명한다. |

## 참고 자료와 AI 도구 활용

- PentestGPT의 역할 분리와 작업 상태 관리 아이디어를 입력 검토, 상태 비교, 결과 설명 단계에 응용했다. [PentestGPT](https://github.com/GreyDGL/PentestGPT)
- PentAGI의 전문 역할 분담을 참고해 응답 헤더·세션 쿠키·인증 로그 담당을 구성했다. 이 프로젝트의 규칙, 검색기, 화면은 별도로 구현했다. [PentAGI](https://github.com/vxcontrol/pentagi)
- Calzavara 등의 연구는 같은 사이트에서도 페이지별 보안 정책이 달라질 수 있음을 보였다. 이를 참고해 HAR에 공통으로 기록된 각 페이지의 배포 전후 설정을 따로 비교한다. [Reining in the Web’s Inconsistencies with Site Policy, NDSS 2021](https://www.ndss-symposium.org/ndss-paper/reining-in-the-webs-inconsistencies-with-site-policy/)
- 보안 설정과 로그 해석의 근거로 OWASP 자료를 참고했다. [HTTP Headers](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Headers_Cheat_Sheet.html) · [Session Management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html) · [Logging](https://cheatsheetseries.owasp.org/cheatsheets/Logging_Cheat_Sheet.html)
- 과제 주제 구체화, 소스와 합성 예시 작성, 테스트 및 문서화에 OpenAI Codex를 사용했다. 실행 중 질의 처리는 저장소의 JavaScript 검색기가 담당한다. [OpenAI Codex](https://openai.com/codex/)
