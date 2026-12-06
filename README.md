# 3AM LAB — 실험노트 001 발행 페이지

Base 네트워크에서 동작하는 **무료(0 ETH) ERC-721 발행 페이지**입니다.
페이지가 지갑에 보내는 트랜잭션은 두 가지뿐입니다.

1. 컨트랙트 배포 — 내장된 `LabPassNFT` 바이트코드 + 생성자 인자(`baseTokenURI`, `mintStart`, `mintEnd`)
2. 카드 1장 발행 — `mint()` (4바이트 셀렉터 `0x1249c58b`)

개인키·시드 구문은 페이지가 받지도, 저장하지도 않습니다. 모든 서명은 사용자의 지갑 앱에서 일어납니다.

- 사이트: https://bang030529-ux.github.io/3amlab-labnotes/
- 메타데이터: https://bang030529-ux.github.io/3amlab-labnotes/metadata/
- 컨트랙트 소스: [contracts/LabPassNFT.sol](./contracts/LabPassNFT.sol)
- 컬렉션 정보: [metadata/collection.json](./metadata/collection.json)

## 발행 조건

| 항목 | 값 |
| --- | --- |
| 표준 | ERC-721 (OpenZeppelin 5.6.1, solc 0.8.39+commit.ce47f2c8.Emscripten.clang) |
| 발행 가격 | 0 ETH (컨트랙트에 결제 함수 없음) |
| 발행량 | 최대 100장, 지갑당 1장 |
| 로열티 | 0% |
| 관리자 | 없음 (owner·업그레이드·인출 함수 없음) |

## 이 바이트코드가 이 소스에서 나왔는지 확인하기

```bash
cd verify
npm install      # solc 0.8.39+commit.ce47f2c8.Emscripten.clang
npm start        # standard-json-input.json → 재컴파일 → config.js 와 바이트 단위 비교
```

생성 바이트코드(생성자 인자 제외) SHA-256: 49abd8f80e0364c6b746a6786a63fc6e12e67660a264bb8f9502e3f57c6b9c45
같은 값이 contracts/BUILD-SHA256.txt 에도 기록되어 있습니다.

## 라이선스

- 코드: MIT
- 아트워크·설명: © 3AM LAB (@3amlab_kr). 개인 열람·전시 목적 외 재배포 금지.

이 컬렉션은 투자 상품이 아니며 가격·수익·향후 발행 배정을 약속하지 않습니다.
