# 공격 테스트 결과

기획안 v3(`history/04_보완본_김사빈_v3.txt`)의 공격 테스트 T01–T27을 그대로 옮겨 실행한 결과다. 모든 테스트는 UI 없이 트랜잭션을 직접 만들어 프로그램에 보낸다. 거절은 오류 코드까지 확인한다.

- 테스트 파일: `programs/third_ledger/tests/ledger.rs` (T·X 항목의 함수는 `tNN_`·`xNN_`, TM01은 `tm_`으로 시작한다.)
- 실행: `cargo test` (LiteSVM, 시계를 옮겨 지급 가능일·대기 시간을 시험)
- 확인한 커밋: T01–T27과 X01–X04는 `dd1d466`(프로그램과 테스트를 처음 올린 커밋), X05–X08을 더한 52개 전체는 `df450a5`(devnet 배포본의 소스), X09·X10을 더한 54개 전체는 `cfc4d27`(devnet 배포본 `9b8c17b`와 프로그램 코드가 같다. 그 사이 바뀐 것은 오류 문구와 프로그램 주소다). TM01과 무작위 순서 테스트는 PR #1에서 더했고(main에는 squash 커밋 `0f54f59`), `0f54f59`에서 ledger 55개와 무작위 순서 테스트 1개가 통과하는 것을 확인했다.

| ID | 시도 | 기대 결과 | 불변식 | 실제 결과 | 오류 코드 |
|---|---|---|---|---|---|
| T01 | 지급 가능일 전 지급 | 거절 | 3 | 통과 | `BeforePayableDate` |
| T02 | 오늘 지급 가능액을 넘는 지급, 보류 금액을 포함한 지급 | 거절 | 3, 5 | 통과 | `ExceedsPayable` |
| T03 | 다른 명세의 수취 계정으로 지급 | 거절 | 1 | 통과 | `PayeeMismatch` |
| T04 | 새 버전이 서명된 뒤 구버전에 묶인 지시로 지급 | 추가 출금 0 | 2, 4 | 통과 (금고 잔액 변화 0) | `InstructionVersionClosed` |
| T05 | 승인되지 않은 지급 지시로 지급 | 거절 | 4 | 통과 | `InstructionNotApproved`, 지시 담당자 키로 승인 시도는 `Unauthorized` |
| T06 | 같은 송금 요청을 두 담당자가 각각 처리 | 총액은 지시 금액 하나 | 4 | 통과 (수취 300 한 번) | `InstructionExists`, `InstructionAlreadyExecuted` |
| T07 | 따로 승인된 두 번째 지시 | 정상 집행 | 4 | 통과 (두 지시 모두 집행) | 없음 |
| T08 | 두 담당자가 서로 다른 지시를 동시에 집행 | 누적이 지급 가능액을 넘지 않음 | 3, 4 | 통과 (한 트랜잭션에 묶어도, 따로 보내도) | `ExceedsPayable` |
| T09 | 승인액이 기지급액보다 작아진 새 버전 | 추가 지급 0, 초과 지급액 표시 | 3 | 통과 (오늘 가능 0, 초과 300 기록) | `ExceedsPayable` |
| T10 | 털린 송금 키로 등록 안 된 계정에 지급, 수취 계정 변경, 명세 서명 | 거절 | 1, 10, 12 | 통과 | `PayeeMismatch`, `CreditorTwoSignersRequired`, `Unauthorized` |
| T11 | 채권자 서명자 한 명만으로 수취 계정 변경, 대기 전 실행 | 거절 | 10 | 통과 | `CreditorTwoSignersRequired`, `PayeeChangeWaiting` |
| T12 | 긴급 정지 중 지급, 한 회사만으로 정지 해제 | 거절 | 13 | 통과 | `Paused`, `ResumeNeedsBothCompanies` |
| T13 | 유출된 명세 서명 키의 의심 기간 명세를 재서명 없이 집행 | 거절 | 13 | 통과 (새 키로 재서명한 뒤에는 집행) | `SuspectStatementNeedsResign` |
| T14 | 명세에 든 debit note로 개별 지급 | 거절 | 6 | 통과 | `NoteInStatement`, 다른 정산 건 명세에 넣으면 `NoteAlreadyUsed`, 수납 기록 시도는 `NoteNotCollectedKind` |
| T15 | 대신 받은 돈을 기록된 수납액보다 많이 송금 | 거절 | 8 | 통과 | `ExceedsCollected` |
| T16 | 미식별 입금을 지급 가능액으로 사용 | 거절 | 9 | 통과 | `InsufficientIdentifiedFunds` |
| T17 | 다른 mint 토큰으로 지급, 같은 계정을 두 번 넘겨 잔액 이중 차감 | 거절 | 구조 검증 | 통과 | `MintNotAllowed`, `ConstraintTokenMint`, `ConstraintDuplicateMutableAccount` |
| T18 | 채권자 서명 없이 채무자 혼자 v1 또는 새 버전 서명 | 확정 안 됨 | 1, 2 | 통과 (현재 버전 그대로) | `CounterpartySignatureRequired` |
| T19 | 채권자 등록 목록에 없는 수취 계정을 넣은 새 명세 | 거절 | 1, 10 | 통과 | `PayeeNotRegistered` |
| T20 | 채무자 Squads로 채권자 쪽 키 교체 | 거절 | 12 | 통과 | `NotOwnCompanyRole` |
| T21 | 같은 정산 건 키로 두 번째 명세 생성 | 거절 | 2 | 통과 | `SettlementExists`, `BadVersionNumber` |
| T22 | 회수 불가액에 손대는 잔액 회수 (지급 가능일 전 포함) | 거절 | 11 | 통과 | `ExceedsWithdrawable`, `RefundAccountMismatch` |
| T23 | 배포된 프로그램 업그레이드 | 거절 | 14 | 통과 (권한이 있을 때는 업그레이드가 되는 것을 먼저 확인) | 로더 오류 `Immutable` |
| T24 | 배분 합계가 지시 금액과 다르거나, 한 debit note의 배분 누계가 그 항목 한도를 넘는 지시 | 거절 | 4 | 통과 | `AllocationSumMismatch`, `ExceedsNoteLimit` |
| T25 | 같은 파일의 서류를 번호만 바꿔 등록 | 거절 | 6 | 통과 | `DuplicateFileHash`, 같은 번호 재등록은 `DuplicateNote` |
| T26 | 미식별 입금을 원래 토큰 계정이 아닌 주소로 반환 | 거절 | 9 | 통과 | `UnidentifiedSourceMismatch` |
| T27 | 다른 서명자 확인 없이 정지를 72시간 넘게 연장 | 거절 | 13 | 통과 (72시간 뒤 정지 자동 만료) | `PauseExtensionNeedsOtherSigner` |

## 기획안 밖에서 더한 공격 테스트

구현을 별도로 검토하면서 찾은 우회 경로를 막고, 막힌 것을 확인하는 테스트를 더했다.

| ID | 시도 | 기대 결과 | 불변식 | 실제 결과 | 오류 코드 |
|---|---|---|---|---|---|
| X01 | 상대 회사가 서명하기 직전에 같은 버전 번호로 명세 내용(금액·지급 가능일·debit note)을 바꿔 다시 올림 | 바뀐 내용에는 서명이 걸리지 않음 | 1 | 통과 | `TermsChanged` |
| X02 | 정지가 72시간 뒤 풀린 다음 다시 정지를 걸어 의심 기간의 시작점을 뒤로 미룸 | 의심 기간은 처음 정지 시각 기준 | 13 | 통과 | `SuspectStatementNeedsResign` |
| X03 | 대신 받은 돈 송금으로 명세 지급분을 끌어 쓰거나, 명세 지급으로 대신 받은 돈을 끌어 씀 | 거절 | 8, 9 | 통과 | `InsufficientIdentifiedFunds` |
| X04 | 채무자 회수 계정으로 채무자 소유가 아닌 계정을 등록 | 거절 | 11 | 통과 | `ConstraintTokenOwner` |
| X05 | 채권자 서명자 A의 키가 샜는데 B만 교체하고 A 유출로 재개, 옛 A 키로 의심 기간 명세 재서명 | 거절 (지정한 키가 교체돼야 재개, 새 키만 재서명) | 13 | 통과 | `LeakedKeyNotRotated`, 옛 키 재서명은 `Unauthorized`, 재서명 전 지급은 `SuspectStatementNeedsResign` |
| X06 | 정지 중(72시간이 지나 저절로 풀린 뒤 포함) 유출됐을 수 있는 키로 명세 제안·서명 | 양사 해제 전까지 거절 | 13 | 통과 | `StatementsFrozenUntilResume` |
| X07 | 정지가 해제 없이 72시간 뒤 풀린 다음, 정지 전 7일 안에 서명된 명세로 지급 | 양사 해제 전까지 거절 (그 전에 서명된 명세는 지급) | 13 | 통과 | `SuspectStatementNeedsResign` |
| X08 | 채무자 서명 키 하나로 대신 받은 돈 수납을 기록해 근거 없는 송금을 엶, 정지 중 기록 | 거절 (서명 키 + 결재자 키) | 8 | 통과 | `Unauthorized`, `Paused` |
| X09 | 송금 키를 교체하지 않고 송금 키 유출 범위로 정지 해제 | 교체를 확정하기 전에는 거절, 확정 뒤 해제하면 옛 송금 키 지급 거절 | 13 | 통과 | `LeakedKeyNotRotated`, `Unauthorized` |
| X10 | 키 유출 없음 범위(`NoKeyLeaked`)로 보관업자 서명 없이, 또는 다른 키를 보관업자 자리에 넣어 해제 | 거절 (양사 각 1인 + 보관업자) | 13 | 통과 | `CustodianSignatureRequired` |
| TM01 | 같은 쪽 명세 키를 두 사건에서 각각 교체하고 해제 | 사건별 7일 구간 사이의 정상 시각은 의심 기간 밖 | 13 | 현재 동작, 가용성 한계, 미수정. 두 번째 해제 뒤 중간 시각까지 의심 대상으로 분류됨 (`tm_two_debtor_incidents_include_dates_between_the_windows`) | 해제 명령은 성공 |

T27에는 만료된 정지를 같은 사람이 다시 거는 경우(`PauseExtensionNeedsOtherSigner`)를, T13에는 유출된 명세 서명 키를 교체하기 전에 재개하는 경우(`LeakedKeyNotRotated`)를 더했다.

검사를 하나씩 지운 프로그램으로 테스트를 다시 돌려, 서명 내용 대조(X01), 정지 재설정(T27, X02), 키 교체 전 재개(T13), 자금 칸 분리(X03 두 곳), 구버전 지시(T04), 지급 가능일(T01), 수취 계정(T03), 지시 1회 집행(T06), 채권자 재서명 키(X05), 정지 중 명세 동결(X06), 만료된 정지의 의심 기간(X07, 양사 검사를 함께 지웠을 때), 수납 기록 2인(X08)이 각각 해당 테스트에서 실패하는 것을 확인했다. 이 변형 시험은 로컬에서 손으로 돌렸고, 패치와 출력은 저장소에 넣지 않았다.

T23은 LiteSVM에서 업그레이드 권한을 없앤 상태를 만들어 시험했다. devnet 배포본은 업그레이드 권한을 없앴고(`docs/devnet.md`), 그 뒤 재배포 시도는 CLI 단계에서 막힌다.

## 불변식별 정상 경로

| 불변식 | 테스트 |
|---|---|
| 1 | `inv01_both_companies_sign_v1_and_payee_from_creditor_list` |
| 2 | `inv02_new_version_inherits_history_and_closes_old` |
| 3 | `inv03_payable_is_approved_minus_paid_minus_held_after_date` |
| 4 | `inv04_instruction_pays_once_with_matching_allocations` |
| 5 | `inv05_hold_keeps_original_approval_and_new_version_clears_it` |
| 6 | `inv06_note_registered_once_and_bound_to_one_settlement` |
| 7 | `inv07_usdc_only_statement_is_accepted_and_mixed_is_not` |
| 8 | `inv08_remittance_within_recorded_collection` |
| 9 | `inv09_unidentified_deposit_kept_apart_and_returned_to_source` |
| 10 | `inv10_payee_change_by_two_creditor_signers_after_48h` |
| 11 | `inv11_debtor_withdraws_only_excess` |
| 12 | `inv12_each_company_rotates_its_own_keys_after_24h` |
| 13 | `inv13_pause_lasts_72h_extension_and_both_company_resume` |
| 14 | `inv14_initialize_requires_upgrade_authority` (업그레이드 권한자가 아닌 키의 초기화 거절 포함. 배포본의 업그레이드 불가는 T23과 `docs/devnet.md`) |

장면 1·2는 `scene1_statement_correction_on_handover_day`, `scene2_leaked_payer_key`, `scene2_variant_leaked_statement_key_cannot_redirect`에서 표의 숫자를 그대로 확인한다. 장면 1 끝에서 금고 출금 1,300 = 정산 건 누적 지급 1,300 = 화물별 배분 합계 1,300 = A사 수취 1,300이다.
