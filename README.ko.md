# KLineStudio · K线工坊

**언어:** [中文](README.md) · [English](README.en.md) · [日本語](README.ja.md) · **한국어**

**[데스크톱 다운로드](https://github.com/SteveKazer/KLineStudio/releases)** — Windows / macOS / Linux (x64 + arm64).

[lightweight-charts](https://github.com/tradingview/lightweight-charts) v5용 TradingView 스타일 드로잉 도구 라이브러리와, 바로 쓸 수 있는 중국 A주식 차트 워크벤치(KLineStudio).

## 하이라이트

**드로잉 라이브러리** (npm 패키지)
- 87종 도구, TradingView 기본 스타일과 배치 규칙 (목록: [docs/TOOLS.md](docs/TOOLS.md))
- 자석 스냅, 주기별 표시, 다중 선택 / 복제 / 순서, 잠금·숨기기
- 라벨 번역(`formatLabel`)과 숫자 형식 현지화(`setNumberFormat`)
- 마우스 / 터치 / 펜 지원; JSON 내보내기·가져오기(마이그레이션 포함)

**워크벤치** (`demo/`, 데스크톱 앱)
- 동재(東財) 전 주기 + 다중 창 + 역순 캔들; 14종 지표; 전 / 후 복권
- 갭 밴드는 되돌려진 만큼 얇아지고, 표시 숫자도 남은 구간을 따름; Floor Pivot 지지·저항(7선, 자동으로 한 단계 굵은 기준)
- 즐겨찾기 + 그룹(우클릭 이동) + 통합 검색; 동재 무료 시세, 커스텀 API, AKShare 브리지
- 중 / 영 UI, 다크 / 라이트 테마, JSON 내보내기, WebDAV 동기화, 업데이트 확인

## 빠른 시작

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
drawings.setTool('fib-retracement');
drawings.importJSON(localStorage.getItem('drawings') ?? '[]');
```

## 문서

- [docs/TOOLS.md](docs/TOOLS.md) — 87종 도구 목록
- [docs/API.md](docs/API.md) — `DrawingManager` 전체 레퍼런스
- [docs/WORKBENCH.md](docs/WORKBENCH.md) — 워크벤치 상세(데이터 소스 / 갭 / 피벗 / 데스크톱 셸)
- [CHANGELOG.md](CHANGELOG.md)

## 라이선스

MIT
