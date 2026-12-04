# KLineStudio · K线工坊

**언어:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · **한국어**

**[데스크톱 다운로드](https://github.com/SteveKazer/KLineStudio/releases)** — Windows x64/arm64, macOS x64/arm64, Linux x64/arm64.

KLineStudio는 [lightweight-charts](https://github.com/tradingview/lightweight-charts) v5용
TradingView 스타일 드로잉 도구 87종과, 그 위에 만든 차트 터미널(`demo/`)입니다.
데스크톱 버전은 [Tauri 2](https://tauri.app) 기반입니다.

## 차트 터미널 기능

- **주기** — 1m~30m, 1h~4h, 1d~5d, 1w~3w, 1mo/2mo/분기/반기/연. 임의 주기 입력, 다중 페인, 역캔들 보기.
- **갭(공백)** — 최대 3개. 밴드는 "이후 봉들이 아직 되돌아오지 못한 남은 구간"만 그립니다(상승 갭은 위에서, 하락 갭은 아래에서 얇아짐). 표시 숫자는 발생 당시 구간이며, 0.01 갭도 1px 밴드로 표시합니다. 완전히 메워진 갭은 사라집니다.
- **지지 / 저항** — 고전 플로어 피벗(Floor Pivot). 확정 봉 하나의 H/L/C로 7개 수준을 한 번에 계산합니다: `P=(H+L+C)/3`, `R1=2P−L`, `R2=P+(H−L)`, `R3=H+2(P−L)`, `S1=2P−H`, `S2=P−(H−L)`, `S3=L−2(H−P)`. 기준 봉은 항상 **차트보다 한 단계 큰 주기**(분/시간→전일, 일→전주, 주→전월, 월→전분기, 분기/반기/연→전년)에서 가져옵니다. 같은 주기로 재면 7줄이 한 줄로 뭉개지므로, 한 단계 위가 답입니다. 생성 중인 봉은 사용하지 않습니다. 모든 수준에 라벨을 표시하며, 촘촘할 때는 간격을 좁혀서라도 전부 그립니다.
- **지표** — 메인: MA/BOLL/EXPMA/SAR, 서브: VOL/MACD/KDJ/RSI/BIAS/CCI/DMI/OBV/WR/PSY(각 최대 8개 라인 개별 설정). 전일/후일 조정 지원.
- **관심 목록** — 검색창 하나로 전 시장 통합 검색, 즐겨찾기와 등락률, 그룹 접기·순서 변경, 우클릭 이동/삭제.
- **도구 UI** — 각 행에 도구 모양 미리보기. 행에 마우스를 올리면 오른쪽에 클릭 횟수 안내가 표시됩니다.
- **테마** — 기본은 다크. 라이트 / 시스템 따라가기 선택 가능, 스크롤바도 테마 연동 얇은 스타일.
- **WebDAV 동기화** — 데스크톱은 Rust(`kline_http_request`)에서 직접 요청하므로 CORS에 막히지 않습니다. 업로드는 실제 URL과 HTTP 상태를 알려 주고, 상위 폴더가 없으면 MKCOL로 자동 생성합니다. **자동 동기화**(기본 꺼짐)는 변경될 때마다 워크스페이스를 전송합니다.
- **업데이트 확인** — 설정 → About에 "업데이트 확인" 버튼. **자동 업데이트**(기본 꺼짐)를 켜면 시작 시 GitHub의 최신 `desktop-v*` 릴리스를 한 번 확인하고, 새 버전이 있으면 다운로드 페이지로 안내합니다.

## 데이터 소스

기본은 East Money 공개 API(키 불필요, 최소 1분봉). 내장 심볼은 A주 3대 지수이고
검색으로 전 종목을 찾을 수 있습니다. 설정 → 데이터 소스에서 `Custom API`
(`[{time,open,high,low,close}]`를 반환하는 HTTP 템플릿) 또는 **AKShare**로
전환할 수 있습니다. AKShare는 Python 라이브러리이므로 동봉한
`tools/akshare_bridge.py`(표준 라이브러리만 사용, 약 230줄)를 로컬에서 실행해
`GET /kline?symbol=&period=&adjust=&limit=`로 사용합니다:

```bash
pip install akshare
python tools/akshare_bridge.py          # http://127.0.0.1:8765
```

요청이 실패하면 East Money → Tencent → 캐시 순으로 대체하며 상태 표시줄에
어느 소스가 응답했는지 알려 줍니다.

## 라이브러리로 사용하기

```bash
npm install lightweight-charts-drawing lightweight-charts
```

```typescript
import { createChart, CandlestickSeries } from 'lightweight-charts';
import { DrawingManager } from 'lightweight-charts-drawing';

const chart = createChart(document.getElementById('chart')!, { autoSize: true });
const series = chart.addSeries(CandlestickSeries);
series.setData(bars);

const drawings = new DrawingManager(chart, series, { magnet: 'weak' });
drawings.setTool('fib-retracement');          // 도구 준비
drawings.add({ kind: 'trend-line', points: [ /* ... */ ] });

drawings.exportJSON();  // 저장
drawings.importJSON('[]');                     // 복원
```

옵션·메서드·이벤트의 전체 목록은 [영어 README](README.en.md)와
[docs/TOOLS.md](docs/TOOLS.md)를 참고하세요. 마우스 동작은 TradingView 방식
(클릭 배치, Shift 45도 제한, Escape 단계 해제, Ctrl 다중 선택, 터치는 두 번째
손가락으로 배치 취소)입니다.

## 빌드

```bash
npm run demo        # 개발 서버
npm run build:demo  # dist-demo/
npm run desktop:dev # Tauri 개발
npm run desktop:build  # Tauri 빌드
```

데스크톱 릴리스는 `desktop-vX.Y.Z` 태그로 잘라 6개 대상
(Windows/macOS/Linux × x64/arm64)을 한 번에 빌드합니다.

## License

MIT
