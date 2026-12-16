# 아이디어 노트 API

아이디어 생성과 기록 CRUD를 제공하는 백엔드 저장소입니다. 화면은 이 저장소의 추적 대상에서 분리한 독립 Git 저장소 `frontend/`에 있습니다. 프론트는 백엔드 소스를 import하지 않고 HTTP API로 연결합니다.

## 로컬 실행

Node.js 22.13 이상이 필요합니다.

```powershell
npm.cmd ci
npm.cmd run dev
```

백엔드: http://127.0.0.1:5174

다른 터미널에서 프론트를 실행합니다.

```powershell
cd frontend
npm.cmd ci
npm.cmd run dev
```

프론트: http://127.0.0.1:5173. 프론트 개발 서버가 /api와 /common을 백엔드로 프록시합니다. 프론트 폴더는 다른 위치로 옮겨도 독립 실행할 수 있습니다. 설정은 프론트 README를 참고하세요.

## API

| 경로 | 역할 |
| --- | --- |
| GET / | 서비스 식별 JSON |
| POST /api/generate | Gemini 중계. x-gemini-key 헤더와 categoryId·topic·constraints JSON 사용 |
| GET /api/ideas | 아이디어 목록. x-client-id UUID 헤더 필요 |
| POST /api/ideas | 아이디어 저장. x-client-id UUID 헤더 필요 |
| GET/PATCH/DELETE /api/ideas/:id | 아이디어 상세·수정·삭제 |
| GET /common/health | DB SELECT 1 검사. status=ok / database=up |
| GET /common/deploy-demo | 배포 버전과 Pod 이름 |

Gemini 키는 요청마다 전달하고 서버에 저장하지 않습니다. 구글 로그인용 Firebase 웹 API 키는 코드에 두지 않고 GitHub Secret `FIREBASE_API_KEY`로 등록해 이미지 빌드 때 넣습니다. 키를 바꾸면 Actions에서 Dev Registry(dev)와 Deploy(main)를 수동 실행해 다시 배포합니다. API 사용 시 동일 출처의 리버스 프록시를 사용합니다. 프론트의 기록은 IndexedDB에 보관합니다. 서버 CRUD는 설정의 ‘서버 백업’에서 사용자가 누를 때만 쓰며, 백업 코드가 x-client-id입니다.

## 검증과 배포

```powershell
npm.cmd run typecheck
npm.cmd test
npm.cmd run build
```

백엔드를 로컬에서 실행하면 /는 API 식별 JSON을 반환합니다. 배포 이미지 빌드는 [프론트 저장소](https://github.com/jungjae0821/idea-note-frontend)의 Dockerfile에 지정한 커밋을 별도 단계에서 빌드하고 정적 파일을 Worker의 공개 자산 디렉터리에 복사합니다. 개발 배포는 /team8/ 주소에서 화면과 API를 같은 출처로 제공합니다. /api와 /common 경로는 백엔드가 처리합니다.

## 교실 main 배포

main에 push하면 GitHub Actions가 테스트 후 `docker.minq.live/team8/idea-support-server`에 이미지를 올리고 digest를 커밋합니다. Argo CD가 이 커밋을 classroom-main 클러스터의 `team8` 네임스페이스에 반영합니다.

- GitHub Actions 시크릿: `REGISTRY_USER`, `REGISTRY_PASSWORD`
- 이미지의 화면 기본 경로: `/`
- 외부 공개 주소는 없습니다. `https://daelim.minq.live/main/`은 이 앱이 아니라 교실 공용 Spring 앱이 응답합니다.

확인할 때는 Service를 로컬 포트로 연결한 뒤 http://127.0.0.1:8080 을 엽니다.

```powershell
kubectl --context classroom-team8 port-forward -n team8 service/idea-note 8080:8080
```

기술: Vinext/Vite, Cloudflare Worker 호환 런타임, Drizzle, D1(SQLite). 컨테이너 실행은 .wrangler/state에 데이터를 보관하며 classroom-main 학교 클러스터에서 PVC를 연결합니다. 프론트는 React/Vite 정적 사이트로 따로 빌드·배포합니다.
