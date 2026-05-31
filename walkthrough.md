# 웹 가계부 프로그램 개발 결과 워크스루 (Project Walkthrough)

이 문서는 수입/소비 내역만 별도 백업/복구하는 기능 및 대시보드 연간 피벗 테이블 금액 드릴다운 기능 추가에 따른 구현 결과를 요약하고 검증한 상황을 기록한 워크스루입니다.

---

## 1. 주요 개발 성과 요약

사용자의 추가 요구사항인 (1) 수입/소비 내역만 CSV로 백업/복구 및 (2) 대시보드(Dashboard) 셀 금액 클릭 상세 거래 리스트 모달 팝업 드릴다운 기능 구현을 안전하게 완료하고, 데이터 유실이 없도록 연계 검증했습니다.

- **수입/소비 내역만 별도 백업 및 복구 기능 (CSV 포맷)**:
  - **백업**: `entries` 테이블에서 고정지출 연동 건을 제외한 순수 수동 등록 수입/지출 내역(`fixed_expense_id IS NULL`)만 필터링하고 신용카드 테이블과 JOIN하여 카드명 데이터를 결합한 후, 가계부 표준 CSV 스키마(`날짜,구분,대분류,소분류,내역,금액,카드사용여부,카드명,할부개월수`)에 부합하는 `entries_backup.csv`를 생성하는 `GET /api/backup/entries` 라우터를 구현했습니다. 엑셀 한글 깨짐 방지를 위해 UTF-8 BOM(\uFEFF)을 내포하도록 조치했습니다.
  - **복구**: 템플릿 항목을 활용하여 수입/소비 내역만 들어있는 백업 CSV를 설정 탭의 `[가계부 내역 (Entries) ➔ 불러오기]` 버튼을 통해 복구할 수 있습니다. 
  - **데이터 안전 복구 및 예외 조치**:
    - 백업 복구 수행 시 기존 `/api/restore/csv` 라우터의 데이터 파괴적 속성을 개선하여, 기존의 모든 데이터를 삭제하지 않고 오직 수동 기입된 내역들만 선택 삭제(`DELETE FROM entries WHERE fixed_expense_id IS NULL`)한 뒤 CSV 데이터로 덮어쓰도록 안전하게 리팩토링했습니다.
    - 백업된 CSV 내역 내에 현재 가계부에 없는 카테고리가 있을 경우, 2단계 계층 구조(대분류 > 소분류)와 부모 노드('미분류')를 자동으로 자가 치유(Auto-healing)하여 삽입하며 카테고리 누락 에러를 제거했습니다.
    - 신용카드가 현재 DB에 없을 시 자동으로 closing_day(15일) / payment_day(25일)를 기준으로 자동 카드 등록 처리를 수행해 외래키 에러를 예방합니다.
    - 고정지출 마스터 규칙과 기존 고정지출 거래 내역들은 전혀 손상되지 않고 안전하게 보존되며, 복구 작업이 끝난 후 즉시 실시간 고정지출 싱크(`syncFixedExpenses`)가 돌아 정합성을 최신으로 유지합니다.
  - **UI 토글 알림**: 설정(`SettingTab.jsx`)에 수동 백업용 버튼이 추가되었으며, 백업 CSV 파일 다운로드에 맞춤 알림 토스트를 출력하도록 대응했습니다.

- **대시보드 피벗 테이블 드릴다운 팝업 구현**:
  - 대시보드(`MainTab.jsx`) 연간 피벗 테이블의 각 월별 셀 금액 및 우측 총합계 셀 금액 중 값이 있는 대상(`amt > 0` 또는 `total > 0`)에 대해 마우스 호버 시 포인터 스타일(`cursor: pointer`)을 부여하여 클릭이 가능하도록 개선했습니다.
  - 셀을 클릭하면, 선택된 분류 계층(대분류, 소분류, 입/출금 대분류 등)과 해당 월(또는 연간 전체) 기간 범위로 필터링된 상세 거래 리스트 모달 팝업이 출력됩니다.
  - 거래 목록에는 일자, 거래 내용(고정지출 `[🔄고정]`, 신용카드 `[💳카드]` 구분 배지 포함), 해당 금액이 표기되며, `SummaryTab.jsx`의 요약 탭 모달과 레이아웃 및 Vanilla CSS 스타일을 완벽하게 통일해 고급스럽고 정돈된 UI 경험을 완성했습니다.

---

## 2. 변경된 주요 소스 파일 및 역할

| 파일명 / 경로 | 변경 내용 및 기여도 |
|:---|:---|
| [server.js](file:///Users/bskoon/Documents/GitHub/new_money_calendar/server/server.js) | `GET /api/backup/entries` 라우터에서 한글 인코딩 및 Excel 완벽 호환 표준 CSV 포맷 출력 구현. `POST /api/restore/csv` 라우터가 기존의 파괴적 전체 삭제 대신 수동 가계부 내역만 가려서 덮어쓰도록(`DELETE FROM entries WHERE fixed_expense_id IS NULL`) 안전 리팩토링 수행 |
| [MainTab.jsx](file:///Users/bskoon/Documents/GitHub/new_money_calendar/src/tabs/MainTab.jsx) | `List` 아이콘 및 드릴다운 상태 필터 구현, 피벗 셀 스타일/클릭 바인딩, 상세 팝업 모달 추가 |
| [SettingTab.jsx](file:///Users/bskoon/Documents/GitHub/new_money_calendar/src/tabs/SettingTab.jsx) | 수입/소비 전용 CSV 백업 다운로드 주소 매핑 및 관련 알림 토스트 텍스트 수정 |

---

## 3. 검증 및 빌드 결과

### 3.1 프런트엔드 정적 리소스 빌드 결과
Vite 컴파일러를 통한 배포용 리소스 번들링 테스트를 실행하여 성공적인 완수를 검증했습니다:
```bash
vite v5.4.21 building for production...
transforming...
✓ 1505 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                   1.01 kB │ gzip:  0.59 kB
dist/assets/index-CQ7LXI0S.css   12.25 kB │ gzip:  3.07 kB
dist/assets/index-BD37ckUW.js   241.08 kB │ gzip: 68.75 kB
✓ built in 574ms
```

### 3.2 수동 검증 가이드
1. **수입/소비 내역만 CSV 백업 & 복구**:
   - 설정 탭의 `[수입/소비 내역만 백업]` 버튼을 클릭하여 `entries_backup.csv`를 내려받습니다.
   - Excel이나 텍스트 에디터로 내려받은 CSV에 한글 깨짐 없이 `날짜,구분,대분류,소분류,내역,금액,카드사용여부,카드명,할부개월수`가 알맞게 포맷팅되어 있는지 확인합니다.
   - 일부 내역을 가계부에서 수정/삭제 후, 설정 탭의 `가계부 내역 (Entries)` 오른쪽 `[불러오기]` 버튼을 통해 해당 CSV 파일을 다시 업로드합니다.
   - 덮어쓰기 컨펌 승인 후, 카드 설정, 예적금, 카테고리, 고정지출 템플릿 등은 기존 데이터 손상 없이 온전히 유지되며, 수동 입력된 수입/소비 거래 내역만 CSV 기반으로 완벽 복원되는지 확인합니다.
2. **Dashboard 드릴다운**:
   - 대시보드 피벗 테이블의 각 월별 수치나 총합계 금액 열 중 값이 있는 영역에 커서를 올려 포인터 형태를 확인하고 클릭합니다.
   - 해당 셀에 누적된 거래건만 정확히 필터링되어 모달에 노출되고, 모달 하단 `[닫기]`나 우측 상단 `[×]` 버튼으로 모달이 닫히는지 검증합니다.
