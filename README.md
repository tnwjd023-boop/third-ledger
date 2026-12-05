# 세 번째 장부: 한일 포워더 USDC 정산 지급 통제

Busan Blockchain Hackathon 2026 Secure the Chain 트랙 출품작.

## 30초 요약

- **한 문장:** 한 회사의 키가 모두 털려도, 상대 회사가 서명하지 않는 한 명세의 금액·수취 계정·버전은 바뀌지 않는다. 근거는 공격 테스트 T18·T19·T20·X01([`docs/attack-tests.md`](docs/attack-tests.md))이다.
- **영상:** TODO(영상 링크)
- **위협 모델:** 키마다 혼자 할 수 있는 최대 피해 — [`docs/threat-model.md`](docs/threat-model.md)
- **devnet:** 업그레이드 권한을 없앤 프로그램 `BLVrLLxUTJPiJJtvHMp4FSrfXGrX3rrRk8Sd9HdMd9Rx`, 장면 1·2와 Squads 실행 트랜잭션 — [`docs/devnet.md`](docs/devnet.md)
- **무작위 순서 테스트:** 명령 순서를 무작위로 섞어 장부 불변식을 확인한 결과 — [`docs/fuzz.md`](docs/fuzz.md)

두 회사가 서명한 정산 명세와 그에 묶인 지급 기록을 솔라나에 세 번째 장부로 두고, 그 명세의 지급 가능액 안에서만 USDC가 나가게 하는 프로그램이다. 담당자가 옛 명세를 보고 지급을 누르거나 송금 키가 새도, 오늘 보낼 수 있는 금액은 현재 명세가 정한다.

- 기획안 최신판: [`docs/기획안.md`](docs/기획안.md) (원본: `history/04_보완본_김사빈_v3.docx`)
- 누가 무엇을 어떤 과정으로 주고받았는지: [`history/PROCESS.md`](history/PROCESS.md)
- 공격 테스트 T01–T27·X01–X10과 가용성 한계 TM01 결과: [`docs/attack-tests.md`](docs/attack-tests.md)
- [키별 최대 피해와 미식별 입금의 반환 조건](docs/threat-model.md)
- [무작위 순서 테스트와 실행 결과](docs/fuzz.md)
- [재현 가능한 빌드](docs/verifiable-build.md)
- [관리자 콘솔과 브라우저 서명](docs/admin-console.md)
- [감시자 규칙과 로컬 데모](docs/watcher.md)
- devnet 프로그램 `BLVrLLxUTJPiJJtvHMp4FSrfXGrX3rrRk8Sd9HdMd9Rx`(업그레이드 권한 없음, X01–X10 포함)과 장면 실행 트랜잭션: [`docs/devnet.md`](docs/devnet.md)

## 빌드와 테스트

```
anchor build
cargo test
```

Anchor 1.2.2, Agave 4.1.2, Rust 1.89(`rust-toolchain.toml`). 테스트는 LiteSVM으로 돌린다. 지급 가능일, 24·48·72시간 대기, 7일 의심 기간을 시험하려면 시계를 옮길 수 있어야 해서 로컬 validator 대신 이걸 골랐다.

`cargo test`는 장면 3개, 불변식 14개, T01–T27 27개, 구현 검토 뒤 더한 X01–X10 10개, 가용성 한계 TM01 1개, 무작위 순서 테스트 1개를 돌린다. 모두 56개다.

## 장면 실행

```
npm install
RPC_URL=http://127.0.0.1:8899 node scripts/scene1.mjs   # 장면 1 (담당자가 바뀐 날의 명세 정정)
RPC_URL=http://127.0.0.1:8899 node scripts/scene2.mjs   # 장면 2 (경리 송금 키 유출) 앞부분
RPC_URL=http://127.0.0.1:8899 node scripts/squads.mjs   # B사 Squads v4 금고로 거래 쌍 생성·입금·키 교체 제안
# 24시간 뒤: 각 스크립트가 끝에 찍어 주는 상태 파일로 이어서 실행
node scripts/scene2.mjs --finish .keys/<망>/scene2-<실행>.json   # 키 교체 확정, 양사 해제, 새 키로 지급
node scripts/squads.mjs --finish .keys/<망>/squads-<실행>.json   # Squads로 키 교체 확정
```

읽기 전용 화면은 `RPC_URL=... node app/server.mjs`로 띄우고 `http://localhost:5173/?pair=<거래 쌍 주소>&period=202611`을 연다. 계정만 읽어 승인, 기지급, 보류, 오늘 가능, 화물별 입금, 명세 버전, 지급 지시별로 지금 누르면 어떻게 되는지를 3초마다 새로 보여 준다. 서명하는 기능은 없다.

로컬 체인을 띄우는 방법과 출력은 [`docs/local-run.md`](docs/local-run.md)에 있다. 스크립트는 단계마다 기획안 장면 표의 "화면의 숫자"(승인, 기지급, 보류, 오늘 가능, 화물별 입금)를 계정에서 읽어 찍는다. 지급 가능일은 실행 시각 몇십 초 뒤로 둔다. devnet에서는 `RPC_URL`과 `MINT`(Circle devnet USDC)를 넘기고, 스크립트와 화면은 배포본 IDL(`idl/third_ledger-devnet.json`)을 읽는다. 이전 배포본을 읽을 때는 `IDL=idl/third_ledger-devnet-df450a5.json`을 붙인다. 금액은 기획안 숫자 1을 0.001 USDC로 줄여 돌린다(`UNIT`).

## 프로그램

`programs/third_ledger`. 명령은 기획안 명령표를 따르고, 구현하면서 몇 개를 나눴다.

| 명령 | 서명자 | 기획안 명령표 |
|---|---|---|
| `initialize` | 배포자(업그레이드 권한) | 허용 mint(USDC) 고정 |
| `create_pair` / `accept_pair` | 채무자 권한자 / 채권자 권한자 | 거래 쌍과 금고, 회사별 역할 키 |
| `deposit` | 채무자 권한자(Squads 금고) | Squads → 지급 금고 입금 |
| `register_note` | 채권자 서명자 | register_note |
| `propose_payee` / `confirm_payee` / `cancel_payee` | 채권자 2인 / 채권자 / 채무자 서명자·보관업자 | register_payee |
| `open_settlement` | 양사 서명자 | sign_statement의 정산 건 키 |
| `propose_statement` / `sign_statement` | 한쪽 / 다른 쪽 | sign_statement |
| `resign_statement` | 의심 기간에 걸린 회사의 새 서명 키 | 재개 범위(의심 기간) |
| `hold` | 양사 중 한쪽 | hold (해소는 새 버전 서명) |
| `create_instruction` / `approve_instruction` / `cancel_instruction` | 지시 담당자 / 결재자 / 둘 중 하나 | create_instruction / approve_instruction |
| `pay` | 채무자 경리 송금 키 | pay |
| `record_collection` / `request_remittance` | 채무자 서명자 + 결재자 / 채권자 서명자 | request_remittance |
| `record_unidentified` / `return_unidentified` | 채무자 서명자·보관업자 / 양사 서명자 각 1인 | return_unidentified |
| `withdraw_excess` | 채무자 서명자 + 결재자 | withdraw_excess |
| `propose_rotation` / `confirm_rotation` / `cancel_rotation` | 그 회사 권한자 / 그 회사 권한자 / 상대 회사 서명자·보관업자 | rotate_key |
| `pause` / `extend_pause` / `resume` | 양사 서명자·보관업자 / 다른 서명자 / 양사 각 1인(키 유출 없음이면 보관업자까지) | pause / resume |

선지급(`attach_financing`, `advance`), 상계 명세, 은행 지급 반영은 기획안대로 이번 범위 밖이다.

## 설계 결정

기획안이 정하지 않아 구현에서 정한 것과, 명령표와 달리 나눈 것이다.

1. **입금 기록.** `deposit`으로 들어온 금액만 장부 잔액(`identified`)에 더한다. 명령을 거치지 않고 금고에 들어온 USDC는 실제 토큰 잔액과 장부 잔액의 차이로 남고, 지급·송금·회수 어디에도 쓰이지 않는다(불변식 9).
2. **명세 줄은 debit note 단위.** 명세 버전마다 debit note별 승인액과 보류액을 둔다. 보류도 debit note 단위로 건다. 정산 건은 모든 버전에 걸친 누적 지급액과 debit note별 지급 누계를 가진다.
3. **회사 권한자 = 그 회사 Squads 금고 주소.** `create_pair`, `accept_pair`, `deposit`, `propose_rotation`, `confirm_rotation`은 그 주소의 서명을 요구한다. 테스트에서는 일반 키로 대신한다.
4. **명세 서명을 두 명령으로.** 한 트랜잭션에 두 회사가 같이 서명하기 어려워 `propose_statement`(한쪽이 내용과 함께 서명)과 `sign_statement`(다른 쪽 서명)로 나눴다. 아직 확정 전인 버전은 다시 올릴 수 있고, 그때마다 수정 번호가 올라가고 상대 서명은 지워진다. `sign_statement`는 서명자가 본 수정 번호·총액·수취 계정·지급 가능일·상세 해시를 함께 받아, 하나라도 다르면 거절한다. 두 서명이 모두 있어야 확정되고, 확정 트랜잭션 안에서 구버전을 닫고 이력을 승계한다. 구버전에 묶인 지시는 따로 닫지 않고, 지급할 때 지시의 버전이 현재 버전과 다르면 거절한다. 같은 회사가 두 번 서명하면 `CounterpartySignatureRequired`로 거절한다.
5. **정산 건 열기.** `open_settlement`가 (거래 쌍, 정산 기간) 키로 정산 건을 만든다. 거래 쌍이 채권자·채무자·통화(mint)를 정하므로 기획안의 (채권자, 채무자, 정산 기간, 통화) 키와 같다. 같은 키로 두 번 열면 거절한다.
6. **처음 등록하는 수취 계정.** 거래 쌍을 수락할 때(`accept_pair`, 채권자 Squads 서명) 넣는 첫 수취 계정 목록은 48시간 대기 없이 바로 쓴다. 그 뒤의 추가·삭제는 채권자 서명자 2인과 48시간 대기를 거친다.
7. **미식별 입금 반환은 두 단계.** 프로그램은 직접 입금의 출처를 알 수 없어서, 먼저 `record_unidentified`로 출처 토큰 계정과 금액을 기록하고, `return_unidentified`는 양사 서명자 각 1인이 서명해 그 기록의 출처로만 돌려준다.
8. **"2인"의 뜻.** `withdraw_excess`의 채무자 2인은 채무자 명세 서명 키와 결재자 키, `return_unidentified`의 서명자 2인은 양사 서명자 각 1인으로 정했다.
9. **지시 취소.** 승인했지만 집행하지 않을 지시를 닫는 `cancel_instruction`을 더했다. 장면 1의 2단계(지급 가능일 전 2,000 지급 시도) 뒤 그 지시를 취소한다.
10. **정지.** 정지는 72시간 뒤 저절로 풀린다. 연장은 직전에 정지·연장한 사람이 아닌 서명자만 할 수 있고, 해제 없이 풀린 정지를 같은 사람이 다시 거는 것도 연장으로 본다. `resume`은 양사 서명자 각 1인이 서명하고, 유출된 키를 지정한다(송금 키, 채무자 명세 서명 키, 채권자 서명자 A 또는 B). 지정한 키가 정지 뒤 교체됐는지 확인한다. 키가 새지 않았는데 정지를 걸었다면 `NoKeyLeaked`로 해제하고, 이때는 교체 확인과 의심 기간 없이 양사 각 1인에 보관업자까지 셋이 서명한다. 명세 서명 키를 지정하면 처음 정지한 시각 전 7일을 그 회사의 의심 기간으로 둔다. 그 기간에 그 회사가 서명한 명세는 새 키로 `resign_statement`하기 전까지 지급하지 않는다. 정지 당시의 명세 서명 키로는 재서명할 수 없다. 정지가 걸린 뒤 양사가 해제할 때까지는 정지가 72시간 뒤 풀렸더라도 명세 제안·서명·재서명을 받지 않고, 정지 전 7일 안에 서명된 명세는 양사 모두 의심 대상으로 보고 지급하지 않는다. 의심 기간은 회사별로 따로 두고, 다시 지정되면 넓히기만 한다.
11. **초과 지급.** 새 버전의 승인액이 누적 지급액보다 작으면 오늘 가능액은 0이고, 차이를 정산 건의 `overpaid`에 기록한다.
12. **자금 칸 분리.** 명세 지급은 장부 잔액에서 대신 받은 돈 미송금분을 뺀 금액 안에서만, 대신 받은 돈 송금은 장부 잔액에서 미결 명세 미지급 승인액을 뺀 금액 안에서만 나간다. 한쪽 돈이 다른 쪽 지급에 쓰이지 않는다.
13. **채무자 회수 계정.** `create_pair`에서 채무자 권한자 소유의 토큰 계정만 받고, 금고 자신은 받지 않는다. 바꾸는 명령은 없다.
14. **남은 한계.** 기획안의 부분 서명(이의 없는 부분만 먼저 서명)은 따로 만들지 않았다. 이의 없는 debit note만 담은 명세를 먼저 서명하는 것으로 대신한다. 재개 범위(어느 키가 샜는지)는 해제하는 양사 서명자 두 사람이 정한다. 송금 키로 지정하면 교체는 확인하지만 의심 기간은 두지 않는다. 회사 권한자로 등록한 주소가 실제 Squads 금고인지는 프로그램이 확인하지 않는다. 해제 없이 만료된 정지는 기록이 남아, 다음 정지까지 같은 사건으로 보고 의심 기간을 처음 정지 시각으로 잡으며, 처음 정지한 사람은 해제 전까지 다시 정지할 수 없다.
15. **정지 운용의 한계.** 같은 회사의 서명자 둘(채권자 A·B, 또는 채무자 서명자와 보관업자)이 번갈아 연장하면 정지를 계속 이어 갈 수 있다(기획안의 "다른 서명자"가 다른 회사인지 정하지 않았다). 두 회사의 명세 서명 키가 모두 샜으면 해제 한 번에 한 키만 지정할 수 있어 정지를 다시 걸어야 한다. 사고가 나기 전에 키를 미리 교체했다면 해제할 때 한 번 더 교체해야 한다. 취소했거나 구버전에 묶인 지시의 송금 요청 번호는 다시 쓸 수 없다. 대신 받은 돈 수납 기록을 되돌리는 명령은 없다. 의심 기간은 회사마다 하나라서, 몇 달 떨어진 두 사건이 생기면 그 사이에 서명한 명세까지 모두 재서명해야 한다. 재서명은 가장 최근 정지 때의 키만 확인하므로, 예전 사건의 명세를 그 뒤 정지에서 쓰던 키로 재서명하려면 한 번 더 교체해야 한다. 한 사람이 건 정지도 양사가 해제할 때까지 명세 서명을 막는다. 잘못 건 정지는 `NoKeyLeaked`로 풀고, 보관업자 서명이 함께 있어야 한다. 송금 키 범위는 의심 기간을 두지 않으므로, 채무자가 송금 키를 한 번 교체하면(24시간 대기) 보관업자 없이도 양사 서명으로 풀 수 있다. 정지 전에 송금 키를 미리 교체했다면 송금 키 범위로 풀 때 한 번 더 교체하거나 `NoKeyLeaked`로 푼다. 화면은 등록된 수취 토큰 계정이 없거나 동결된 경우까지 보지만, 체인에서 실제로 보내 보기 전의 판정이다. 재서명은 서명할 내용을 따로 받지 않는다(확정된 명세는 내용이 바뀌지 않는다). 보관업자 키는 교체 명령이 없다.
16. **그 밖의 한계.** 상대 회사 서명자나 보관업자는 키 교체·수취 계정 변경을 대기 중 몇 번이든 취소할 수 있다(기획안이 정한 취소 권한). 정산 건 하나에 들어갈 수 있는 debit note는 모든 버전을 합쳐 16개다. 미식별 입금의 출처 계정은 사람이 기록하고, 양사 서명자의 확인이 그 기록을 검증하는 유일한 장치다.
17. **복구 키는 아직 없다.** 기획안 키 표의 복구 키(그 회사 Squads 서명자와 함께 키 교체)는 구현하지 않았다. 키 교체는 그 회사 권한자(Squads 금고)만 한다.
