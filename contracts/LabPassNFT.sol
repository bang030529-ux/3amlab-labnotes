// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import {ERC721} from "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import {Strings} from "@openzeppelin/contracts/utils/Strings.sol";

/**
 * @title  LabPassNFT — 3AM LAB 실험노트 001 (Lab Notes 001)
 * @notice 테스트넷 파일럿용 무료(0 ETH) ERC-721. 실제 배포·서명은 하지 않은 초안이다.
 *
 * 설계 원칙 (TASK-20261206-013 / ChatGPT 교차검증 P0 반영)
 *  1. 결제 경로 없음 — mint()는 nonpayable이고, payable 생성자·receive·fallback·가격 변수·
 *     수수료 수취·withdraw 함수를 두지 않는다. 정상 경로로 ETH를 넣을 방법이 구조적으로 없다.
 *     (강제 송금으로 잔액이 생길 수는 있으므로 "잔액 항상 0"을 보장하지는 않는다.)
 *  2. 관리자 우회 경로 없음 — Ownable/역할/프록시/업그레이드/관리자 민팅/공급량·메타데이터 변경
 *     함수를 두지 않는다. 배포 후 컨트랙트를 바꿀 수 있는 주체가 아무도 없다.
 *  3. 발행 규칙은 배포 시점에 고정 — 총 100개(MAX_SUPPLY), 주소당 평생 1개, 고정 발행 기간.
 *  4. 로열티 0% — ERC-2981 확장과 로열티 수취 로직을 넣지 않는다.
 *     (마켓 자체 수수료와 네트워크 가스는 각각 별개이며 컨트랙트가 통제하지 않는다.)
 *
 * 메타데이터 규약
 *  - baseTokenURI는 "/"로 끝나야 하며, tokenId번 토큰의 URI는 `{baseTokenURI}{tokenId}.json` 이다.
 *  - 예: baseTokenURI = "https://example.org/3amlab/labnotes/001/" → 1.json, 2.json, ...
 *  - 컬렉션 단위 정보는 `{baseTokenURI}collection.json` (contractURI()).
 */
contract LabPassNFT is ERC721 {
    using Strings for uint256;

    /// @notice 발행 상한. 배포 후 변경 불가.
    uint256 public constant MAX_SUPPLY = 100;

    /// @notice 발행 시작·종료 시각 (UNIX seconds, UTC). 배포 후 변경 불가.
    uint64 public immutable mintStart;
    uint64 public immutable mintEnd;

    string private _baseTokenURI;
    uint256 private _nextTokenId = 1;

    /// @notice 주소별 "평생 1개" 기록. 토큰을 양도해도 다시 민팅할 수 없다.
    mapping(address => bool) public hasMinted;

    error MintNotOpen(uint256 currentTime, uint64 start, uint64 end);
    error MaxSupplyReached();
    error AlreadyMinted(address account);
    error InvalidMintWindow(uint64 start, uint64 end);
    error EmptyBaseURI();
    error BaseURINeedsTrailingSlash();
    error ContractCallerNotAllowed();

    constructor(string memory baseTokenURI_, uint64 start_, uint64 end_)
        ERC721("3AM LAB - Lab Notes 001", "LABNOTE")
    {
        bytes memory uriBytes = bytes(baseTokenURI_);
        if (uriBytes.length == 0) revert EmptyBaseURI();
        // 슬래시가 없으면 tokenURI가 영구히 깨진다(수정 함수가 없으므로 배포 전에 막는다).
        if (uriBytes[uriBytes.length - 1] != "/") revert BaseURINeedsTrailingSlash();
        if (start_ >= end_) revert InvalidMintWindow(start_, end_);
        // 배포 시점에 이미 끝난 기간으로 배포하면 아무도 민팅할 수 없다.
        if (end_ <= block.timestamp) revert InvalidMintWindow(start_, end_);
        _baseTokenURI = baseTokenURI_;
        mintStart = start_;
        mintEnd = end_;
    }

    /**
     * @notice 무료 민팅. 호출자당 평생 1개, 발행 기간 안에서만, 상한까지.
     * @dev nonpayable — ETH를 첨부하면 트랜잭션이 되돌아간다.
     */
    function mint() external returns (uint256 tokenId) {
        // 컨트랙트를 통한 대량 수집(팩토리·프록시로 주소 제한 우회)을 막는다.
        // 대가: 스마트 계약 지갑(AA)은 이 함수를 호출할 수 없다 — README §4의 알려진 제약 참고.
        if (msg.sender != tx.origin) revert ContractCallerNotAllowed();
        if (block.timestamp < mintStart || block.timestamp > mintEnd) {
            revert MintNotOpen(block.timestamp, mintStart, mintEnd);
        }
        if (_nextTokenId > MAX_SUPPLY) revert MaxSupplyReached();
        if (hasMinted[msg.sender]) revert AlreadyMinted(msg.sender);

        hasMinted[msg.sender] = true;
        tokenId = _nextTokenId++;
        _safeMint(msg.sender, tokenId);
    }

    /// @notice 지금까지 발행된 수량.
    function totalMinted() external view returns (uint256) {
        return _nextTokenId - 1;
    }

    /// @notice 탐색기·지갑이 관례적으로 호출하는 별칭(ERC721Enumerable 없이 같은 값을 돌려준다).
    function totalSupply() external view returns (uint256) {
        return _nextTokenId - 1;
    }

    /// @notice EIP-7572(contractURI) 지원 표시.
    function supportsInterface(bytes4 interfaceId) public view override returns (bool) {
        return interfaceId == 0xe8a3d485 || super.supportsInterface(interfaceId);
    }

    /// @notice 남은 수량.
    function remaining() external view returns (uint256) {
        uint256 minted = _nextTokenId - 1;
        return minted >= MAX_SUPPLY ? 0 : MAX_SUPPLY - minted;
    }

    /// @notice 지금 민팅이 가능한 상태인지 (기간·상한만 확인하며 주소별 중복은 확인하지 않는다).
    function isMintOpen() external view returns (bool) {
        return block.timestamp >= mintStart &&
            block.timestamp <= mintEnd &&
            _nextTokenId <= MAX_SUPPLY;
    }

    /// @notice 마켓플레이스용 컬렉션 메타데이터 URI.
    function contractURI() external view returns (string memory) {
        return string.concat(_baseTokenURI, "collection.json");
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        _requireOwned(tokenId);
        return string.concat(_baseTokenURI, tokenId.toString(), ".json");
    }

    function _baseURI() internal view override returns (string memory) {
        return _baseTokenURI;
    }
}
