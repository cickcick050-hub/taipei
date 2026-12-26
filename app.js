// カテゴリ設定（表示名・フレーズ種別・ピンカラー）
const CATEGORY_CONFIG = {
    saved:       { label: 'マイスポット', phraseType: 'tourist',     color: '#E6A800' },
    highRated:   { label: '高評価店',     phraseType: 'restaurant',  color: '#1976D2' },
    michelin:    { label: 'ミシュラン',   phraseType: 'restaurant',  color: '#D32F2F' },
    tourist:     { label: '観光スポット', phraseType: 'tourist',     color: '#388E3C' },
    nightmarket: { label: '夜市',         phraseType: 'nightmarket', color: '#F57C00' },
    shopping:    { label: 'ショッピング', phraseType: 'shopping',    color: '#8E24AA' },
    teahouse:    { label: '茶芸館',       phraseType: 'teahouse',    color: '#00695C' }
};

// ユーザー保存スポット用ストレージ設定
const USER_SPOTS_STORAGE_KEY = 'taipeiTrip_userSpots_v1';
const HIDDEN_REMOTE_IDS_KEY = 'taipeiTrip_hiddenRemoteIds_v1';
const REMOTE_SPOTS_URL = 'saved-spots.json';
const IDB_NAME = 'TaipeiTripDB';
const IDB_STORE = 'kv';
const IDB_KEY = 'userSpots';

// 台北・台湾北部（九份・十分・淡水・基隆・桃園空港周辺含む）の緯度経度範囲
const TAIPEI_BOUNDS = {
    minLat: 24.80,
    maxLat: 25.35,
    minLng: 121.15,
    maxLng: 122.05
};

// 星型SVGパス（Googleマップ保存地点のマーカー用）
const STAR_MARKER_PATH = 'M 0,-11 L 3.2,-3.6 L 11,-3.6 L 4.8,1.2 L 7.1,8.8 L 0,4.2 L -7.1,8.8 L -4.8,1.2 L -11,-3.6 L -3.2,-3.6 Z';

// カテゴリ別のGoogle Places追加検索クエリ
const CATEGORY_SEARCH_QUERIES = {
    highRated: [
        '台北 グルメ 人気 飲食店',
        '台北 小籠包 牛肉麺 魯肉飯 人気'
    ],
    tourist: [
        '台北 観光名所 観光スポット',
        '台北 歴史建築 博物館 公園'
    ],
    nightmarket: [
        '台北 夜市 觀光夜市'
    ],
    shopping: [
        '台北 ショッピングモール 百貨店',
        '台北 お土産 パイナップルケーキ 台湾雑貨'
    ],
    teahouse: [
        '台北 茶芸館 台湾茶',
        '猫空 茶芸館 迪化街 茶館'
    ]
};

// ビブグルマン追加補完検索リスト（キュレーションデータにない店舗もPlaces APIで補完）
const bibGourmandExtraList = [
    "Jhen Pin 台北",
    "Lai Kang Shan 台北",
    "Yonghe Chia Hsiang Soy Milk 台北",
    "SÒNG JHAO 台北",
    "Dian Xiao Er (Datong North Road) 台北",
    "San Tung 台北",
    "Serenity (Zhongzheng) 台北",
    "Saffron Fine Indian Cuisine 台北",
    "Pàng 台北",
    "Guang Xing Pork Knuckle 台北"
];

let map = null;
let placesService = null;
let infoWindow = null;
let markers = [];
let stallMarkers = [];
let currentArea = 'all';
let currentCategory = 'all';
let currentSearchQuery = '';
let currentActiveSpot = null;
let selectedSpotKey = null;
let activePopupToken = 0;
let mapAuthFailed = false;
let currentRenderToken = 0;
let userSavedSpots = [];
let remoteSavedSpots = [];
let hiddenRemoteIds = new Set();
let lastStorageWarning = '';

// スポットキー -> Marker / Card 要素マップ（双方向連動用）
const markerBySpotKey = new Map();
const cardBySpotKey = new Map();

// Google Places 詳細情報（写真・営業時間等）のキャッシュ
const placeDetailsCache = new Map();

// カテゴリごとのPlaces API取得結果キャッシュ
const placesCache = {};

const TAIPEI_CENTER = { lat: 25.0478, lng: 121.5319 };

function getAreaConfig(areaKey) {
    if (typeof AREA_CONFIG !== 'undefined' && AREA_CONFIG[areaKey]) {
        return AREA_CONFIG[areaKey];
    }
    return { label: '台北市内', shortLabel: '台北市内', center: TAIPEI_CENTER, zoom: 13 };
}

function getAreaLabel(areaKey) {
    return getAreaConfig(areaKey).label;
}

function getAreaShortLabel(areaKey) {
    return getAreaConfig(areaKey).shortLabel || getAreaConfig(areaKey).label;
}

function inferAreaForSpot(spot) {
    if (spot && spot.area && typeof AREA_CONFIG !== 'undefined' && AREA_CONFIG[spot.area] && spot.area !== 'all') {
        return spot.area;
    }
    const text = [
        spot && spot.name,
        spot && spot.nameZh,
        spot && spot.formatted_address,
        spot && spot.address
    ].filter(Boolean).join(' ');

    if (/(淡水|漁人碼頭|紅毛城|小白宮|阿給|真理街|英專路)/i.test(text)) return 'tamsui';
    if (/(九份|十分|瑞芳|平溪|金瓜石|猴硐)/i.test(text)) return 'jiufen';
    if (/(基隆|和平島|正濱|廟口)/i.test(text)) return 'keelung';
    if (/(烏來|烏来)/i.test(text)) return 'wulai';
    if (/(北投|陽明山|竹子湖|小油坑|地熱谷)/i.test(text)) return 'beitou';
    if (/(貓空|猫空|深坑|木柵|指南路三段)/i.test(text)) return 'maokong';
    if (/(板橋|鶯歌|三峽|三峡|林本源|湳雅)/i.test(text)) return 'newtaipei';

    const coords = getLatLngValues((spot && spot.geometry && spot.geometry.location) || spot);
    if (coords) {
        const { lat, lng } = coords;
        if (lat >= 25.155 && lng <= 121.48) return 'tamsui';
        if (lng >= 121.76) return 'jiufen';
        if (lat >= 25.115 && lng >= 121.69) return 'keelung';
        if (lat <= 24.91 && lng >= 121.48) return 'wulai';
        if (lat >= 25.12 && lng >= 121.48 && lng <= 121.58) return 'beitou';
        if (lat <= 25.01 && lng >= 121.56) return 'maokong';
        if (lng <= 121.47 && lat <= 25.03) return 'newtaipei';
    }
    return 'taipei';
}

function getSpotKey(place) {
    if (!place) return '';
    if (place.id) return `id:${place.id}`;
    if (place.placeId) return `pid:${place.placeId}`;
    const coords = getLatLngValues(place.geometry && place.geometry.location);
    const coordStr = coords ? `${coords.lat.toFixed(4)},${coords.lng.toFixed(4)}` : '';
    return `name:${normalizeNameForDedup(place.name)}:${coordStr}`;
}

function escapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function getCategoryName(category) {
    return (CATEGORY_CONFIG[category] && CATEGORY_CONFIG[category].label) || 'おすすめ';
}

function getCategoryColor(category) {
    return (CATEGORY_CONFIG[category] && CATEGORY_CONFIG[category].color) || '#FF4B4B';
}

function getPhraseTypeForCategory(category) {
    return (CATEGORY_CONFIG[category] && CATEGORY_CONFIG[category].phraseType) || 'tourist';
}

function getLatLngValues(loc) {
    if (!loc) return null;
    const lat = typeof loc.lat === 'function' ? loc.lat() : Number(loc.lat);
    const lng = typeof loc.lng === 'function' ? loc.lng() : Number(loc.lng);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
    if (lat === 0 && lng === 0) return null;
    return { lat, lng };
}

function isInTaipeiArea(lat, lng) {
    if (typeof lat !== 'number' || typeof lng !== 'number' || Number.isNaN(lat) || Number.isNaN(lng)) {
        return false;
    }
    return lat >= TAIPEI_BOUNDS.minLat && lat <= TAIPEI_BOUNDS.maxLat &&
           lng >= TAIPEI_BOUNDS.minLng && lng <= TAIPEI_BOUNDS.maxLng;
}

function looksLikeTaipeiText(text) {
    return /(台北|臺北|新北|taipei|九份|十分|淡水|北投|猫空|貓空|基隆|桃園|信義區|大安區|中山區|中正區|大同區|萬華區|松山區|士林區|文山區)/i.test(text || '');
}

// 2点間の距離（メートル概算）
function distanceMeters(a, b) {
    if (!a || !b) return Infinity;
    const rad = Math.PI / 180;
    const dLat = (b.lat - a.lat) * rad;
    const dLng = (b.lng - a.lng) * rad;
    const lat1 = a.lat * rad;
    const lat2 = b.lat * rad;
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
    return 6371000 * 2 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function normalizeNameForDedup(name) {
    return String(name || '')
        .toLowerCase()
        .replace(/（[^）]*）|\([^)]*\)/g, '')
        .replace(/[\s・\-_　'’"]/g, '');
}

// ==========================================
// ユーザー保存スポット（GitHub saved-spots.json + localStorage + IndexedDB 管理）
// ==========================================
function openSpotsDB() {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === 'undefined') {
            reject(new Error('IndexedDB unavailable'));
            return;
        }
        const req = indexedDB.open(IDB_NAME, 1);
        req.onupgradeneeded = () => {
            const db = req.result;
            if (!db.objectStoreNames.contains(IDB_STORE)) {
                db.createObjectStore(IDB_STORE);
            }
        };
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
    });
}

async function idbSaveUserSpots(spots) {
    try {
        const db = await openSpotsDB();
        await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readwrite');
            tx.objectStore(IDB_STORE).put(spots, IDB_KEY);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
        db.close();
        return true;
    } catch (e) {
        console.warn('IndexedDB save skipped:', e);
        return false;
    }
}

async function idbLoadUserSpots() {
    try {
        const db = await openSpotsDB();
        const result = await new Promise((resolve, reject) => {
            const tx = db.transaction(IDB_STORE, 'readonly');
            const req = tx.objectStore(IDB_STORE).get(IDB_KEY);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
        db.close();
        return Array.isArray(result) ? result.filter(item => item && item.name) : [];
    } catch (e) {
        console.warn('IndexedDB load skipped:', e);
        return [];
    }
}

function loadHiddenRemoteIds() {
    try {
        const raw = localStorage.getItem(HIDDEN_REMOTE_IDS_KEY);
        if (!raw) return new Set();
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? new Set(parsed) : new Set();
    } catch (e) {
        return new Set();
    }
}

function saveHiddenRemoteIds() {
    try {
        localStorage.setItem(HIDDEN_REMOTE_IDS_KEY, JSON.stringify(Array.from(hiddenRemoteIds)));
    } catch (e) {
        console.warn('Failed to save hidden remote ids:', e);
    }
}

function loadUserSavedSpots() {
    try {
        const raw = localStorage.getItem(USER_SPOTS_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(item => item && item.name);
    } catch (e) {
        console.warn('Failed to load user saved spots:', e);
        return [];
    }
}

function saveUserSavedSpots() {
    lastStorageWarning = '';
    let localOk = false;
    try {
        localStorage.setItem(USER_SPOTS_STORAGE_KEY, JSON.stringify(userSavedSpots));
        localOk = true;
    } catch (e) {
        console.error('Failed to save user spots to localStorage:', e);
        lastStorageWarning = 'ブラウザの簡易保存容量（localStorage）を超えたか制限されています。IndexedDBへの保存を試みますが、確実に残すため下の「GitHub用 saved-spots.json を保存」からGitHubへアップロードしてください。';
    }
    idbSaveUserSpots(userSavedSpots);
    updateSavedCountBadges();
    return localOk;
}

function isSameSavedRecord(a, b) {
    if (a.id && b.id && a.id === b.id) return true;
    if (a.googleMapsUrl && b.googleMapsUrl && a.googleMapsUrl === b.googleMapsUrl) return true;
    const k1 = normalizeNameForDedup(a.name);
    const k2 = normalizeNameForDedup(b.name);
    if (k1 && k1 === k2) {
        const hasA = typeof a.lat === 'number' && typeof a.lng === 'number';
        const hasB = typeof b.lat === 'number' && typeof b.lng === 'number';
        if (!hasA || !hasB || distanceMeters({ lat: a.lat, lng: a.lng }, { lat: b.lat, lng: b.lng }) < 120) {
            return true;
        }
    }
    return false;
}

// ブラウザ保存分 + GitHub(saved-spots.json)読込分を統合して返す
function getAllActiveSavedRecords() {
    const merged = [...userSavedSpots];
    remoteSavedSpots.forEach(item => {
        if (!item || !item.name) return;
        if (hiddenRemoteIds.has(item.id)) return;
        if (!merged.some(existing => isSameSavedRecord(existing, item))) {
            merged.push(item);
        }
    });
    return merged;
}

async function loadRemoteSavedSpots() {
    if (window.location.protocol === 'file:') return;
    try {
        const res = await fetch(`${REMOTE_SPOTS_URL}?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const text = await res.text();
        if (!text || !text.trim()) return;

        const { items, isGeoJson } = parseJsonWithMeta(text, REMOTE_SPOTS_URL, 'saved');
        let loaded = items;

        // Google Takeoutの生GeoJSONをそのままsaved-spots.jsonに置いた場合は台北・台湾北部を自動抽出
        if (isGeoJson) {
            loaded = items.filter(item => {
                if (item.lat !== null && item.lng !== null) {
                    return isInTaipeiArea(item.lat, item.lng);
                }
                return looksLikeTaipeiText(`${item.name} ${item.address}`);
            });
        }

        remoteSavedSpots = loaded.map((item, idx) => ({
            id: item.id || `gh_${idx}_${normalizeNameForDedup(item.name).slice(0, 12)}`,
            name: item.name.trim(),
            nameZh: (item.nameZh || item.name).trim(),
            category: CATEGORY_CONFIG[item.category] ? item.category : 'saved',
            phraseType: item.phraseType || getPhraseTypeForCategory(item.category || 'saved'),
            lat: typeof item.lat === 'number' && !Number.isNaN(item.lat) ? item.lat : null,
            lng: typeof item.lng === 'number' && !Number.isNaN(item.lng) ? item.lng : null,
            rating: item.rating || null,
            reviews: item.reviews || 0,
            description: (item.description || '').trim(),
            specialty: (item.specialty || '').trim(),
            address: (item.address || '').trim(),
            googleMapsUrl: (item.googleMapsUrl || '').trim(),
            sourceList: (item.sourceList || 'GitHub保存済み').trim(),
            isFromRemote: true
        }));

        updateSavedCountBadges();
        renderSpots(currentCategory, { skipApiFetch: true });
    } catch (e) {
        console.warn('saved-spots.json load skipped:', e);
    }
}

function updateSavedCountBadges() {
    const allSaved = getAllActiveSavedRecords();
    const count = allSaved.length;
    const remoteVisibleCount = remoteSavedSpots.filter(r => !hiddenRemoteIds.has(r.id)).length;

    const tabCountEl = document.getElementById('saved-tab-count');
    if (tabCountEl) {
        tabCountEl.textContent = count;
        tabCountEl.style.display = count > 0 ? 'inline-block' : 'none';
    }
    const manageCountEl = document.getElementById('saved-manage-count');
    if (manageCountEl) {
        manageCountEl.textContent = `登録済みマイスポット: ${count}件`;
    }
    const sourceDetailEl = document.getElementById('saved-source-detail');
    if (sourceDetailEl) {
        sourceDetailEl.textContent = `（GitHub読込: ${remoteVisibleCount}件 / このブラウザ: ${userSavedSpots.length}件）`;
    }
}

function normalizeUserSpot(item) {
    const hasCoords = typeof item.lat === 'number' && typeof item.lng === 'number' &&
                      !Number.isNaN(item.lat) && !Number.isNaN(item.lng) &&
                      !(item.lat === 0 && item.lng === 0);
    const cat = CATEGORY_CONFIG[item.category] ? item.category : 'saved';
    const normalized = {
        id: item.id,
        name: item.name,
        nameZh: item.nameZh || item.name,
        formatted_address: item.address || '',
        geometry: hasCoords ? { location: { lat: item.lat, lng: item.lng } } : null,
        rating: item.rating || null,
        user_ratings_total: item.reviews || 0,
        description: item.description || (item.sourceList ? `Googleマップ「${item.sourceList}」から追加したスポットです。` : 'Googleマップから追加したマイスポットです。'),
        specialty: item.specialty || (item.sourceList ? `Googleマップ保存リスト: ${item.sourceList}` : '★ マイスポット'),
        customCategory: cat,
        phraseType: item.phraseType || getPhraseTypeForCategory(cat),
        googleMapsUrl: item.googleMapsUrl || '',
        sourceList: item.sourceList || '',
        area: item.area || '',
        types: [],
        isCurated: false,
        isUserSaved: true,
        isFromRemote: Boolean(item.isFromRemote)
    };
    normalized.area = inferAreaForSpot(normalized);
    return normalized;
}

function getUserSpotsForCategory(category) {
    const allSaved = getAllActiveSavedRecords();
    if (category === 'saved' || category === 'all') {
        return allSaved.map(normalizeUserSpot);
    }
    return allSaved
        .filter(item => item.category === category)
        .map(normalizeUserSpot);
}

function deleteUserSpotById(id) {
    let changed = false;
    const before = userSavedSpots.length;
    userSavedSpots = userSavedSpots.filter(item => item.id !== id);
    if (userSavedSpots.length !== before) {
        saveUserSavedSpots();
        changed = true;
    }
    if (remoteSavedSpots.some(item => item.id === id)) {
        hiddenRemoteIds.add(id);
        saveHiddenRemoteIds();
        updateSavedCountBadges();
        changed = true;
    }
    if (changed) {
        renderSpots(currentCategory, { skipApiFetch: true });
    }
}

function addUserSpotsBatch(newItems) {
    let added = 0;
    let skippedDup = 0;

    const existingRecords = getAllActiveSavedRecords();

    newItems.forEach(item => {
        if (!item || !item.name) return;
        const candidateRecord = {
            id: item.id || `user_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
            name: item.name.trim(),
            nameZh: (item.nameZh || item.name).trim(),
            category: CATEGORY_CONFIG[item.category] ? item.category : 'saved',
            phraseType: item.phraseType || getPhraseTypeForCategory(item.category || 'saved'),
            lat: typeof item.lat === 'number' && !Number.isNaN(item.lat) ? item.lat : null,
            lng: typeof item.lng === 'number' && !Number.isNaN(item.lng) ? item.lng : null,
            rating: item.rating || null,
            reviews: item.reviews || 0,
            description: (item.description || '').trim(),
            specialty: (item.specialty || '').trim(),
            address: (item.address || '').trim(),
            googleMapsUrl: (item.googleMapsUrl || '').trim(),
            sourceList: (item.sourceList || '').trim(),
            createdAt: item.createdAt || new Date().toISOString()
        };

        const dup = existingRecords.some(existing => isSameSavedRecord(existing, candidateRecord));
        if (dup) {
            skippedDup++;
            return;
        }

        userSavedSpots.unshift(candidateRecord);
        existingRecords.unshift(candidateRecord);
        added++;
    });

    if (added > 0) {
        saveUserSavedSpots();
    }
    return { added, skippedDup };
}

// ==========================================
// GoogleマップURL & Takeoutファイルパーサー
// ==========================================
function parseGoogleMapsUrl(rawUrl) {
    const result = { name: '', lat: null, lng: null, isUrl: false, isShortUrl: false };
    if (!rawUrl || typeof rawUrl !== 'string') return result;

    const trimmed = rawUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) {
        result.isUrl = true;
    }
    if (/maps\.app\.goo\.gl|goo\.gl\/maps/i.test(trimmed)) {
        result.isShortUrl = true;
    }

    // 1) ピン本体の座標 (!3dLAT!4dLNG) を最優先で抽出
    const pinRe = /!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/g;
    let pinMatch;
    while ((pinMatch = pinRe.exec(trimmed)) !== null) {
        result.lat = parseFloat(pinMatch[1]);
        result.lng = parseFloat(pinMatch[2]);
    }

    // 2) /@LAT,LNG 形式
    if (result.lat === null) {
        const atMatch = trimmed.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
        if (atMatch) {
            result.lat = parseFloat(atMatch[1]);
            result.lng = parseFloat(atMatch[2]);
        }
    }

    // 3) ?q=LAT,LNG / query=LAT,LNG / ll=LAT,LNG 形式
    if (result.lat === null) {
        const qCoordMatch = trimmed.match(/[?&](?:q|query|ll)=(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
        if (qCoordMatch) {
            result.lat = parseFloat(qCoordMatch[1]);
            result.lng = parseFloat(qCoordMatch[2]);
        }
    }

    // 店名抽出: /maps/place/ENCODED_NAME/
    const placeMatch = trimmed.match(/\/maps\/place\/([^/@?]+)/);
    if (placeMatch && placeMatch[1]) {
        try {
            const decoded = decodeURIComponent(placeMatch[1].replace(/\+/g, ' ')).trim();
            if (decoded && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(decoded)) {
                result.name = decoded;
            }
        } catch (e) {
            // ignore decode error
        }
    }

    // ?q=店名 形式（座標ではない場合）
    if (!result.name) {
        const qNameMatch = trimmed.match(/[?&](?:q|query)=([^&]+)/);
        if (qNameMatch && qNameMatch[1]) {
            try {
                const decoded = decodeURIComponent(qNameMatch[1].replace(/\+/g, ' ')).trim();
                if (decoded && !/^-?\d+(\.\d+)?,\s*-?\d+(\.\d+)?$/.test(decoded) && !/^place_id:/i.test(decoded)) {
                    result.name = decoded;
                }
            } catch (e) {
                // ignore
            }
        }
    }

    return result;
}

// RFC 4180準拠CSVパーサー（セル内改行・引用符エスケープ・UTF-8 BOM対応）
function parseCsvRows(text) {
    const clean = text.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [];
    let field = '';
    let inQuotes = false;

    for (let i = 0; i < clean.length; i++) {
        const ch = clean[i];
        const next = clean[i + 1];

        if (inQuotes) {
            if (ch === '"' && next === '"') {
                field += '"';
                i++;
            } else if (ch === '"') {
                inQuotes = false;
            } else {
                field += ch;
            }
        } else {
            if (ch === '"') {
                inQuotes = true;
            } else if (ch === ',') {
                row.push(field);
                field = '';
            } else if (ch === '\r' && next === '\n') {
                row.push(field);
                rows.push(row);
                row = [];
                field = '';
                i++;
            } else if (ch === '\n' || ch === '\r') {
                row.push(field);
                rows.push(row);
                row = [];
                field = '';
            } else {
                field += ch;
            }
        }
    }

    if (field.length > 0 || row.length > 0) {
        row.push(field);
        rows.push(row);
    }

    return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

function getSourceListNameFromFilename(fileName) {
    return String(fileName || '')
        .replace(/\.[^.]+$/, '')
        .replace(/^(Saved Places|保存済みの場所)$/i, 'スター付き（保存済みの場所）');
}

function parseJsonWithMeta(text, fileName, defaultCategory) {
    const parsed = JSON.parse(text.replace(/^\uFEFF/, ''));
    const listName = getSourceListNameFromFilename(fileName);
    const items = [];

    // 1) Google Takeout GeoJSON (Saved Places.json / 保存済みの場所.json / ラベル付きの場所.json)
    if (parsed && parsed.type === 'FeatureCollection' && Array.isArray(parsed.features)) {
        parsed.features.forEach(feature => {
            if (!feature || typeof feature !== 'object') return;
            const props = feature.properties || {};
            const loc = props.location || props.Location || {};
            const geom = feature.geometry || {};
            let lat = null;
            let lng = null;

            // 座標抽出①: geometry.coordinates ([lng, lat])
            if (Array.isArray(geom.coordinates) && geom.coordinates.length >= 2) {
                const rawLng = Number(geom.coordinates[0]);
                const rawLat = Number(geom.coordinates[1]);
                if (!Number.isNaN(rawLat) && !Number.isNaN(rawLng) && !(rawLat === 0 && rawLng === 0)) {
                    lat = rawLat;
                    lng = rawLng;
                }
            }

            // 座標抽出②: properties.Location['Geo Coordinates'] / properties.location.geo_coordinates
            if (lat === null) {
                const geo = loc['Geo Coordinates'] || loc.geo_coordinates || props['Geo Coordinates'] || null;
                if (geo && typeof geo === 'object') {
                    const gLat = Number(geo.Latitude !== undefined ? geo.Latitude : geo.latitude);
                    const gLng = Number(geo.Longitude !== undefined ? geo.Longitude : geo.longitude);
                    if (!Number.isNaN(gLat) && !Number.isNaN(gLng) && !(gLat === 0 && gLng === 0)) {
                        lat = gLat;
                        lng = gLng;
                    }
                }
            }

            // 座標抽出③: Google Maps URL
            const googleMapsUrl = props['Google Maps URL'] || props.google_maps_url || props.url || props.URL || '';
            const urlInfo = parseGoogleMapsUrl(googleMapsUrl);
            if (lat === null && urlInfo.lat !== null) {
                lat = urlInfo.lat;
                lng = urlInfo.lng;
            }

            const name = String(
                loc.name ||
                loc['Business Name'] ||
                loc.Name ||
                props.Title ||
                props.title ||
                props.name ||
                props.Name ||
                urlInfo.name ||
                ''
            ).trim();
            if (!name) return;

            const address = String(
                loc.address ||
                loc.Address ||
                props.address ||
                props.Address ||
                ''
            ).trim();
            const comment = String(
                props.Comment ||
                props.comment ||
                props.note ||
                props.Note ||
                ''
            ).trim();

            items.push({
                name,
                nameZh: name,
                category: defaultCategory,
                lat,
                lng,
                address,
                description: comment || `Googleマップ「${listName}」から取り込んだスポットです。`,
                specialty: `Googleマップ: ${listName}`,
                googleMapsUrl,
                sourceList: listName
            });
        });
        return { items, isGeoJson: true };
    }

    // 2) 本アプリのバックアップJSON配列 または { spots: [...] } オブジェクト
    const arr = Array.isArray(parsed)
        ? parsed
        : (parsed && Array.isArray(parsed.spots) ? parsed.spots : null);

    if (arr) {
        arr.forEach(entry => {
            if (!entry || !entry.name) return;
            const parsedLat = entry.lat !== null && entry.lat !== undefined && entry.lat !== '' ? Number(entry.lat) : null;
            const parsedLng = entry.lng !== null && entry.lng !== undefined && entry.lng !== '' ? Number(entry.lng) : null;
            items.push({
                id: entry.id || undefined,
                name: entry.name,
                nameZh: entry.nameZh || entry.name,
                category: CATEGORY_CONFIG[entry.category] ? entry.category : defaultCategory,
                lat: parsedLat !== null && !Number.isNaN(parsedLat) ? parsedLat : null,
                lng: parsedLng !== null && !Number.isNaN(parsedLng) ? parsedLng : null,
                rating: entry.rating || null,
                reviews: entry.reviews || 0,
                address: entry.address || '',
                description: entry.description || '',
                specialty: entry.specialty || `インポート: ${listName}`,
                googleMapsUrl: entry.googleMapsUrl || '',
                sourceList: entry.sourceList || listName
            });
        });
        return { items, isGeoJson: false };
    }

    throw new Error('対応していないJSON形式です（Google Takeoutの「保存済みの場所.json」または本アプリの「saved-spots.json」を選択してください）。');
}

function parseGeoJsonOrBackupJson(text, fileName, defaultCategory) {
    return parseJsonWithMeta(text, fileName, defaultCategory).items;
}

function parseTakeoutCsv(text, fileName, defaultCategory) {
    const rows = parseCsvRows(text);
    if (rows.length < 2) return [];

    const listName = getSourceListNameFromFilename(fileName);

    // ヘッダー行を探す（先頭数行のどこかに Title / タイトル / URL がある）
    let headerIndex = 0;
    for (let i = 0; i < Math.min(rows.length, 5); i++) {
        const joined = rows[i].map(c => c.trim().toLowerCase()).join('|');
        if (/(title|タイトル|name|名前|url)/.test(joined)) {
            headerIndex = i;
            break;
        }
    }

    const headers = rows[headerIndex].map(h => h.trim().toLowerCase());
    const findCol = (patterns) => headers.findIndex(h => patterns.some(p => h === p || h.includes(p)));

    const titleCol = findCol(['title', 'タイトル', 'name', '名前', 'スポット']);
    const noteCol = findCol(['note', 'メモ', 'memo']);
    const urlCol = findCol(['url', 'リンク', 'link']);
    const commentCol = findCol(['comment', 'コメント']);
    const addressCol = findCol(['address', '住所']);
    const latCol = findCol(['latitude', 'lat', '緯度']);
    const lngCol = findCol(['longitude', 'lng', 'lon', '経度']);

    const items = [];
    for (let i = headerIndex + 1; i < rows.length; i++) {
        const cols = rows[i];
        const rawTitle = titleCol >= 0 ? (cols[titleCol] || '').trim() : (cols[0] || '').trim();
        const rawUrl = urlCol >= 0 ? (cols[urlCol] || '').trim() : '';
        const rawNote = noteCol >= 0 ? (cols[noteCol] || '').trim() : '';
        const rawComment = commentCol >= 0 ? (cols[commentCol] || '').trim() : '';
        const rawAddress = addressCol >= 0 ? (cols[addressCol] || '').trim() : '';

        let lat = latCol >= 0 && cols[latCol] ? parseFloat(cols[latCol]) : null;
        let lng = lngCol >= 0 && cols[lngCol] ? parseFloat(cols[lngCol]) : null;
        if (Number.isNaN(lat)) lat = null;
        if (Number.isNaN(lng)) lng = null;

        const urlInfo = parseGoogleMapsUrl(rawUrl);
        if (lat === null && urlInfo.lat !== null) {
            lat = urlInfo.lat;
            lng = urlInfo.lng;
        }

        const name = rawTitle || urlInfo.name;
        if (!name) continue;

        const combinedMemo = [rawNote, rawComment].filter(Boolean).join(' / ');

        items.push({
            name,
            nameZh: name,
            category: defaultCategory,
            lat,
            lng,
            address: rawAddress,
            description: combinedMemo || `Googleマップ「${listName}」から取り込んだスポットです。`,
            specialty: `Googleマップ: ${listName}`,
            googleMapsUrl: rawUrl,
            sourceList: listName
        });
    }

    return items;
}

function parseKmlFile(text, fileName, defaultCategory) {
    const parser = new DOMParser();
    const doc = parser.parseFromString(text, 'application/xml');
    if (doc.querySelector('parsererror')) {
        throw new Error('KMLファイルの読み込みに失敗しました。');
    }

    const listName = getSourceListNameFromFilename(fileName);
    const placemarks = Array.from(doc.getElementsByTagName('Placemark'));
    const items = [];

    placemarks.forEach(pm => {
        const nameEl = pm.getElementsByTagName('name')[0];
        const descEl = pm.getElementsByTagName('description')[0];
        const coordsEl = pm.getElementsByTagName('coordinates')[0];

        const name = nameEl ? nameEl.textContent.trim() : '';
        if (!name) return;

        let lat = null;
        let lng = null;
        if (coordsEl) {
            const firstPair = coordsEl.textContent.trim().split(/\s+/)[0];
            if (firstPair) {
                const parts = firstPair.split(',');
                if (parts.length >= 2) {
                    const parsedLng = parseFloat(parts[0]);
                    const parsedLat = parseFloat(parts[1]);
                    if (!Number.isNaN(parsedLat) && !Number.isNaN(parsedLng)) {
                        lat = parsedLat;
                        lng = parsedLng;
                    }
                }
            }
        }

        const rawDesc = descEl ? descEl.textContent.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() : '';

        items.push({
            name,
            nameZh: name,
            category: defaultCategory,
            lat,
            lng,
            address: '',
            description: rawDesc || `Googleマイマップ「${listName}」から取り込んだスポットです。`,
            specialty: `Googleマイマップ: ${listName}`,
            googleMapsUrl: lat !== null ? `https://www.google.com/maps/search/?api=1&query=${lat},${lng}` : '',
            sourceList: listName
        });
    });

    return items;
}

// ==========================================
// キュレーションデータ取得・マージ
// ==========================================
function getCuratedSpots(category) {
    if (category === 'saved') return [];
    const source = typeof taipeiData !== 'undefined' && Array.isArray(taipeiData) ? taipeiData : [];
    const filtered = category === 'all'
        ? source
        : source.filter(item => item.category === category);

    return filtered.map(item => ({
        id: item.id,
        name: item.name,
        nameZh: item.nameZh || item.name,
        formatted_address: item.address || '',
        geometry: {
            location: { lat: item.lat, lng: item.lng }
        },
        rating: item.rating,
        user_ratings_total: item.reviews || 0,
        description: item.description || '',
        specialty: item.specialty || '',
        area: item.area || inferAreaForSpot(item),
        customCategory: item.category,
        phraseType: item.phraseType || getPhraseTypeForCategory(item.category),
        types: [],
        isCurated: true,
        isUserSaved: false
    }));
}

function isDuplicatePlace(candidate, existingList) {
    const candKey = normalizeNameForDedup(candidate.name);
    const candCoords = getLatLngValues(candidate.geometry && candidate.geometry.location);

    return existingList.some(item => {
        const itemKey = normalizeNameForDedup(item.name);
        const itemZhKey = normalizeNameForDedup(item.nameZh);
        if (candKey && (candKey === itemKey || candKey === itemZhKey || itemKey.includes(candKey) || candKey.includes(itemKey))) {
            return true;
        }
        const itemCoords = getLatLngValues(item.geometry && item.geometry.location);
        if (candCoords && itemCoords && distanceMeters(candCoords, itemCoords) < 60) {
            return true;
        }
        return false;
    });
}

function mergeSpots(primaryList, extraList) {
    const merged = [...primaryList];
    (extraList || []).forEach(place => {
        if (!place || !place.name) return;
        if (!isDuplicatePlace(place, merged)) {
            merged.push(place);
        }
    });
    return merged;
}

function showMapAuthErrorGuide() {
    mapAuthFailed = true;
    const currentUrl = window.location.href;
    const isFileProtocol = window.location.protocol === 'file:';
    const originPattern = isFileProtocol
        ? 'http://localhost:8080/*'
        : `${window.location.origin}/*`;

    const mapEl = document.getElementById('map');
    if (mapEl) {
        mapEl.innerHTML = '<div class="map-loading">Google Maps の認証設定が必要です（下の厳選スポット＆マイスポットは引き続きご利用いただけます）</div>';
    }

    const banner = document.getElementById('map-error-banner');
    if (banner) {
        banner.innerHTML = `
            <div class="map-error-box">
                <h3><i class="ri-error-warning-fill"></i> Google Maps API の認証エラーが発生しました</h3>
                <p>APIキーの「ウェブサイトの制限（HTTPリファラー）」により地図表示がブロックされています。下の厳選スポット・マイスポット・タクシー提示カード・中国語フレーズは引き続き利用できます。</p>
                <p style="margin-top:0.5rem;">現在のURL: <code>${escapeHtml(currentUrl)}</code></p>
                <ol>
                    ${isFileProtocol ? '<li>HTMLファイルを直接開いています（<code>file://</code>）。同じフォルダの <code>start_app.bat</code> をダブルクリックして <code>http://localhost:8080/</code> で開いてください。</li>' : ''}
                    <li><a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud Console（認証情報）</a> で該当のAPIキーを開き、<code>${escapeHtml(originPattern)}</code> を許可リストに追加してください。</li>
                    <li><strong>Maps JavaScript API</strong> と <strong>Places API (New) / Places API</strong> が有効になっていることを確認してください。</li>
                </ol>
            </div>
        `;
    }
}

window.gm_authFailure = function() {
    showMapAuthErrorGuide();
};

window.handleMapsScriptError = function() {
    mapAuthFailed = true;
    const mapEl = document.getElementById('map');
    if (mapEl) {
        mapEl.innerHTML = '<div class="map-loading">地図を読み込めませんでした（オフラインまたは接続エラー）。下のスポット一覧はご利用いただけます。</div>';
    }
};

// ==========================================
// 初期化
// ==========================================
let appBooted = false;
function bootApp() {
    if (appBooted) return;
    appBooted = true;
    try { hiddenRemoteIds = loadHiddenRemoteIds(); } catch (e) { console.error(e); }
    try { userSavedSpots = loadUserSavedSpots(); } catch (e) { console.error(e); }
    try { updateSavedCountBadges(); } catch (e) { console.error(e); }
    try { initAreaFilters(); } catch (e) { console.error(e); }
    try { initFilters(); } catch (e) { console.error(e); }
    try { initSearch(); } catch (e) { console.error(e); }
    try { initModal(); } catch (e) { console.error(e); }
    try { initImportModal(); } catch (e) { console.error(e); }
    // 地図の読み込みを待たず、厳選データ＋マイスポットを即座に表示
    try { renderSpots(currentCategory); } catch (e) { console.error(e); }

    // localStorageが空だった場合はIndexedDBから自動復元を試みる
    if (userSavedSpots.length === 0) {
        idbLoadUserSpots().then(restored => {
            if (restored.length > 0 && userSavedSpots.length === 0) {
                userSavedSpots = restored;
                try { localStorage.setItem(USER_SPOTS_STORAGE_KEY, JSON.stringify(userSavedSpots)); } catch (e) {}
                updateSavedCountBadges();
                renderSpots(currentCategory, { skipApiFetch: true });
            }
        });
    }

    // GitHub(サーバー)上の saved-spots.json を自動読み込み
    loadRemoteSavedSpots();
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootApp);
} else {
    bootApp();
}

window.initMap = async function() {
    if (typeof google === 'undefined' || !google.maps) return;

    try {
        if (typeof google.maps.importLibrary === 'function') {
            await google.maps.importLibrary('maps');
            await google.maps.importLibrary('places');
        }
    } catch (e) {
        console.warn('importLibrary warning:', e);
    }

    if (mapAuthFailed) return;

    map = new google.maps.Map(document.getElementById('map'), {
        center: TAIPEI_CENTER,
        zoom: 12,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: true,
        clickableIcons: true,
        styles: [
            {
                "featureType": "poi",
                "elementType": "labels",
                "stylers": [
                    { "visibility": "simplified" }
                ]
            }
        ]
    });

    infoWindow = new google.maps.InfoWindow({
        maxWidth: 340
    });

    infoWindow.addListener('closeclick', () => {
        setSelectedSpotCard(null);
    });

    // マップの何もない場所をクリックしたらポップアップを閉じる
    map.addListener('click', (e) => {
        if (!e || !e.placeId) {
            if (infoWindow) infoWindow.close();
            setSelectedSpotCard(null);
        }
    });

    if (google.maps.places && google.maps.places.PlacesService) {
        placesService = new google.maps.places.PlacesService(map);
    }

    renderSpots(currentCategory);
};

function selectAreaTab(area) {
    currentArea = area || 'all';
    document.querySelectorAll('.area-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.area === currentArea);
    });
    const headingEl = document.getElementById('list-area-heading');
    if (headingEl) {
        headingEl.textContent = currentArea === 'all'
            ? 'お勧めスポット'
            : `${getAreaLabel(currentArea)} のスポット`;
    }
    if (infoWindow) infoWindow.close();
    setSelectedSpotCard(null);
    renderSpots(currentCategory);
}

function initAreaFilters() {
    document.querySelectorAll('.area-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            selectAreaTab(e.currentTarget.dataset.area);
        });
    });
}

function selectCategoryTab(category) {
    currentCategory = category;
    document.querySelectorAll('.filter-btn').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.filter === category);
    });
    if (infoWindow) infoWindow.close();
    setSelectedSpotCard(null);
    renderSpots(category);
}

function initFilters() {
    const filterBtns = document.querySelectorAll('.filter-btn');

    filterBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            selectCategoryTab(e.currentTarget.dataset.filter);
        });
    });
}

function initSearch() {
    const input = document.getElementById('spot-search');
    const clearBtn = document.getElementById('search-clear');
    if (!input) return;

    input.addEventListener('input', () => {
        currentSearchQuery = input.value.trim();
        if (clearBtn) {
            clearBtn.style.display = currentSearchQuery ? 'flex' : 'none';
        }
        renderSpots(currentCategory, { skipApiFetch: true });
    });

    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            input.value = '';
            currentSearchQuery = '';
            clearBtn.style.display = 'none';
            renderSpots(currentCategory, { skipApiFetch: true });
            input.focus();
        });
    }
}

function filterByArea(spots, area) {
    if (!area || area === 'all') return spots;
    return spots.filter(place => (place.area || inferAreaForSpot(place)) === area);
}

function filterByKeyword(spots, keyword) {
    if (!keyword) return spots;
    const q = keyword.toLowerCase();
    return spots.filter(place => {
        const haystack = [
            place.name,
            place.nameZh,
            place.formatted_address,
            place.description,
            place.specialty,
            place.sourceList,
            getCategoryName(place.customCategory),
            getAreaLabel(place.area || inferAreaForSpot(place))
        ].join(' ').toLowerCase();
        return haystack.includes(q);
    });
}

function getPlacesCacheKey(area, category) {
    return `${area || 'all'}_${category}`;
}

function getCachedExtrasForCategory(category, area = currentArea) {
    if (category === 'saved') return [];
    if (category === 'all') {
        const allCached = Object.values(placesCache).flat();
        return filterByArea(allCached, area);
    }
    const direct = placesCache[getPlacesCacheKey(area, category)] || [];
    if (area === 'all') {
        const matched = Object.entries(placesCache)
            .filter(([k]) => k.endsWith(`_${category}`))
            .flatMap(([, v]) => v);
        return matched;
    }
    return filterByArea(direct, area);
}

// ==========================================
// スポット一覧・マーカー描画
// ==========================================
async function renderSpots(category, options = {}) {
    const token = ++currentRenderToken;
    const activeArea = currentArea;
    const userSpots = filterByArea(getUserSpotsForCategory(category), activeArea);
    const curated = filterByArea(getCuratedSpots(category), activeArea);
    const cachedExtras = getCachedExtrasForCategory(category, activeArea);

    // マイスポットを先頭に、キュレーションデータは全件保持（マイスポットとの重複のみ除外）し、Places補完分を重複排除マージ
    const dedupedCurated = userSpots.length > 0
        ? curated.filter(c => !isDuplicatePlace(c, userSpots))
        : curated;
    const baseMerged = [...userSpots, ...dedupedCurated];
    const initialList = filterByKeyword(mergeSpots(baseMerged, cachedExtras), currentSearchQuery);

    drawSpotsAndMarkers(initialList, {
        loadingMore: !options.skipApiFetch && canFetchExtraPlaces(category, activeArea)
    });

    if (options.skipApiFetch || !canFetchExtraPlaces(category, activeArea)) {
        return;
    }

    try {
        const fetchedExtras = await fetchExtraPlacesForCategory(category, activeArea);
        if (token !== currentRenderToken || mapAuthFailed) return;

        placesCache[getPlacesCacheKey(activeArea, category)] = fetchedExtras;
        const areaFilteredExtras = filterByArea(fetchedExtras, activeArea);
        const updatedList = filterByKeyword(mergeSpots(baseMerged, areaFilteredExtras), currentSearchQuery);
        drawSpotsAndMarkers(updatedList, { loadingMore: false });
    } catch (e) {
        console.warn('Additional Places fetch skipped:', e);
        if (token !== currentRenderToken) return;
        drawSpotsAndMarkers(initialList, { loadingMore: false });
    }
}

function hasPlacesApiAvailable() {
    if (mapAuthFailed || !map) return false;
    const hasNewApi = Boolean(google && google.maps && google.maps.places && google.maps.places.Place && typeof google.maps.places.Place.searchByText === 'function');
    return hasNewApi || Boolean(placesService);
}

function canFetchExtraPlaces(category, area = currentArea) {
    if (!hasPlacesApiAvailable()) return false;
    if (category === 'all' || category === 'saved') return false;
    if (placesCache[getPlacesCacheKey(area, category)]) return false;
    return true;
}

function buildAreaSearchQueries(category, area) {
    if (area === 'all' || area === 'taipei') {
        return CATEGORY_SEARCH_QUERIES[category] || [];
    }
    const areaName = getAreaLabel(area);
    const suffixMap = {
        highRated: [`${areaName} グルメ 人気 飲食店`],
        tourist: [`${areaName} 観光スポット 名所`],
        nightmarket: [`${areaName} 夜市`],
        shopping: [`${areaName} お土産 ショッピング`],
        teahouse: [`${areaName} 茶芸館 カフェ 台湾茶`]
    };
    return suffixMap[category] || [];
}

async function fetchExtraPlacesForCategory(category, area = currentArea) {
    const results = [];
    const phraseType = getPhraseTypeForCategory(category);
    const areaCfg = getAreaConfig(area);
    const searchCenter = areaCfg.center || TAIPEI_CENTER;

    if (category === 'michelin') {
        if (area !== 'all' && area !== 'taipei') return results;
        for (let i = 0; i < bibGourmandExtraList.length; i++) {
            if (mapAuthFailed) break;
            try {
                const rs = await doTextSearch({
                    query: bibGourmandExtraList[i],
                    location: TAIPEI_CENTER,
                    radius: 15000
                });
                if (rs && rs.length > 0) {
                    const place = rs[0];
                    place.customCategory = 'michelin';
                    place.phraseType = 'restaurant';
                    place.area = inferAreaForSpot(place);
                    results.push(place);
                }
            } catch (e) {
                console.warn(e);
            }
            await new Promise(r => setTimeout(r, 150));
        }
        return results;
    }

    const queries = buildAreaSearchQueries(category, area);
    for (const q of queries) {
        if (mapAuthFailed) break;
        try {
            let rs = await doTextSearch({
                query: q,
                location: searchCenter,
                radius: area === 'taipei' || area === 'all' ? 12000 : 8000
            });
            if (category === 'highRated') {
                rs = rs.filter(r => r.rating && r.rating >= 3.8);
            }
            rs.forEach(place => {
                place.customCategory = category;
                place.phraseType = phraseType;
                place.area = area !== 'all' ? area : inferAreaForSpot(place);
                results.push(place);
            });
        } catch (e) {
            console.warn('Query failed:', q, e);
        }
    }

    return results;
}

function setSelectedSpotCard(spotKey, { scroll = false } = {}) {
    selectedSpotKey = spotKey;
    cardBySpotKey.forEach((cardEl, key) => {
        const isTarget = Boolean(spotKey) && key === spotKey;
        cardEl.classList.toggle('is-selected', isTarget);
        if (isTarget && scroll) {
            cardEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
        }
    });
}

function drawSpotsAndMarkers(places, { loadingMore = false } = {}) {
    const spotListContainer = document.getElementById('spot-list');
    const spotCountEl = document.getElementById('spot-count');

    if (spotCountEl) {
        spotCountEl.textContent = `${places.length}件`;
    }

    clearMarkers();
    clearStallMarkers();
    markerBySpotKey.clear();
    cardBySpotKey.clear();

    spotListContainer.innerHTML = '';

    if (places.length === 0) {
        if (currentCategory === 'saved' && !currentSearchQuery && currentArea === 'all') {
            spotListContainer.innerHTML = `
                <div class="empty-saved-guide">
                    <h3><i class="ri-star-smile-fill" style="color:#FFB703;"></i> まだマイスポットがありません</h3>
                    <p>Googleマップで保存したスター付き・行きたい場所リストのファイル（JSON / CSV / KML）を一括取り込みしたり、URLや店名から1件ずつ追加できます。</p>
                    <button type="button" class="primary-btn" id="empty-open-import-btn" style="max-width:280px;">
                        <i class="ri-map-pin-add-line"></i> Googleマップの保存地点を追加
                    </button>
                </div>
            `;
            const emptyBtn = document.getElementById('empty-open-import-btn');
            if (emptyBtn) {
                emptyBtn.addEventListener('click', openImportModal);
            }
        } else {
            spotListContainer.innerHTML = '<p style="padding:1.25rem; text-align:center; color:#6C757D;">条件に一致するスポットが見つかりませんでした。<br><small>別の地区やカテゴリに切り替えてみてください。</small></p>';
        }
        if (map && !mapAuthFailed && currentArea !== 'all') {
            const areaCfg = getAreaConfig(currentArea);
            map.panTo(areaCfg.center);
            map.setZoom(areaCfg.zoom);
        }
        return;
    }

    const bounds = map && typeof google !== 'undefined' && google.maps
        ? new google.maps.LatLngBounds()
        : null;

    places.forEach(place => {
        const spotKey = getSpotKey(place);
        const areaKey = place.area || inferAreaForSpot(place);
        place.area = areaKey;

        const card = document.createElement('div');
        card.className = 'spot-card';
        if (spotKey === selectedSpotKey) {
            card.classList.add('is-selected');
        }

        const subTitle = place.nameZh && place.nameZh !== place.name
            ? `${place.nameZh} ・ ${place.formatted_address || ''}`
            : (place.formatted_address || '');

        const infoText = place.description
            ? place.description
            : `クチコミ数: ${place.user_ratings_total || 0}件`;

        const specialtyHtml = place.specialty
            ? `<div class="spot-specialty-tag"><i class="ri-price-tag-3-line"></i><span>${escapeHtml(place.specialty)}</span></div>`
            : '';

        const ratingText = place.rating
            ? `<span class="card-rating"><i class="ri-star-fill"></i> ${place.rating}${place.user_ratings_total ? ` <small style="color:#6C757D;font-weight:500;">(${Number(place.user_ratings_total).toLocaleString()}件)</small>` : ''}</span>`
            : (place.isUserSaved ? `<span class="card-rating"><i class="ri-star-fill"></i> マイ保存</span>` : '<span></span>');

        const savedPill = place.isUserSaved && place.customCategory !== 'saved'
            ? `<span class="user-saved-pill"><i class="ri-star-fill"></i>保存</span>`
            : '';

        card.innerHTML = `
            <div class="spot-card-header">
                <div>
                    <h3 class="spot-title">${escapeHtml(place.name)}${savedPill}</h3>
                    <p class="spot-title-zh">${escapeHtml(subTitle)}</p>
                </div>
                <div class="spot-card-badges">
                    <span class="category-badge badge-${escapeHtml(place.customCategory)}">${escapeHtml(getCategoryName(place.customCategory))}</span>
                    <span class="area-pill-badge"><i class="ri-map-pin-2-line"></i>${escapeHtml(getAreaShortLabel(areaKey))}</span>
                </div>
            </div>
            <p class="spot-info">${escapeHtml(infoText)}</p>
            ${specialtyHtml}
            <div class="card-footer">
                ${ratingText}
                <div class="card-footer-actions">
                    <button type="button" class="map-focus-btn" title="マップ上で写真・営業時間を表示">
                        <i class="ri-map-pin-line"></i> 地図
                    </button>
                    <button type="button" class="view-btn">詳細 <i class="ri-arrow-right-line"></i></button>
                </div>
            </div>
        `;

        const mapBtn = card.querySelector('.map-focus-btn');
        const detailBtn = card.querySelector('.view-btn');

        if (mapBtn) {
            mapBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                focusSpotOnMap(place, { scrollToMapOnMobile: true });
            });
        }

        if (detailBtn) {
            detailBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                openModal(place);
            });
        }

        card.addEventListener('click', () => {
            if (window.innerWidth >= 840 && map && !mapAuthFailed) {
                focusSpotOnMap(place, { scrollToMapOnMobile: false });
            } else {
                openModal(place);
            }
        });

        cardBySpotKey.set(spotKey, card);
        spotListContainer.appendChild(card);

        if (map && !mapAuthFailed && place.geometry && place.geometry.location) {
            const coords = getLatLngValues(place.geometry.location);
            if (coords) {
                const pinColor = getCategoryColor(place.customCategory);
                const iconConfig = place.isUserSaved
                    ? {
                        path: STAR_MARKER_PATH,
                        scale: 1.05,
                        fillColor: '#FFB703',
                        fillOpacity: 1,
                        strokeColor: '#FFFFFF',
                        strokeWeight: 1.8
                    }
                    : {
                        path: google.maps.SymbolPath.CIRCLE,
                        scale: 8.5,
                        fillColor: pinColor,
                        fillOpacity: 0.94,
                        strokeColor: '#FFFFFF',
                        strokeWeight: 2
                    };

                const marker = new google.maps.Marker({
                    position: coords,
                    map: map,
                    title: place.name,
                    zIndex: place.isUserSaved ? 200 : 100,
                    icon: iconConfig
                });

                marker.addListener('click', () => {
                    openSpotPopup(place, marker, { scrollCard: true });
                });

                markers.push(marker);
                markerBySpotKey.set(spotKey, marker);
                if (bounds) bounds.extend(coords);
            }
        }
    });

    if (loadingMore) {
        const note = document.createElement('p');
        note.className = 'api-status-note';
        note.textContent = 'Googleマップから周辺のおすすめスポットを追加検索中...';
        spotListContainer.appendChild(note);
    }

    if (map && !mapAuthFailed && bounds && !bounds.isEmpty()) {
        map.fitBounds(bounds);
        const listener = google.maps.event.addListener(map, "idle", function() {
            if (map.getZoom() > 15) map.setZoom(15);
            google.maps.event.removeListener(listener);
        });
    }
}

function focusSpotOnMap(place, { scrollToMapOnMobile = false } = {}) {
    if (!place) return;
    const spotKey = getSpotKey(place);
    const marker = markerBySpotKey.get(spotKey);

    if (scrollToMapOnMobile && window.innerWidth < 840) {
        const mapSection = document.querySelector('.map-section');
        if (mapSection) {
            mapSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
    }

    if (map && !mapAuthFailed) {
        const coords = getLatLngValues(place.geometry && place.geometry.location);
        if (coords) {
            map.panTo(coords);
            if (map.getZoom() < 15) map.setZoom(15);
        }
        if (marker) {
            openSpotPopup(place, marker, { scrollCard: false });
            return;
        }
    }

    openModal(place);
}

// ==========================================
// マップタップ時のGoogleマップ情報ポップアップ（写真・営業時間等）
// ==========================================
function formatPriceLevel(priceLevel) {
    if (priceLevel === null || priceLevel === undefined) return '';
    if (typeof priceLevel === 'number') {
        if (priceLevel <= 0) return '無料';
        return '$'.repeat(Math.min(4, priceLevel));
    }
    const mapLevel = {
        PRICE_LEVEL_FREE: '無料',
        PRICE_LEVEL_INEXPENSIVE: '$',
        PRICE_LEVEL_MODERATE: '$$',
        PRICE_LEVEL_EXPENSIVE: '$$$',
        PRICE_LEVEL_VERY_EXPENSIVE: '$$$$'
    };
    return mapLevel[priceLevel] || '';
}

function getTodayWeekdayIndex() {
    // Google Places weekdayDescriptions は月曜(0)〜日曜(6)の順
    const jsDay = new Date().getDay(); // 0=日, 1=月, ... 6=土
    return jsDay === 0 ? 6 : jsDay - 1;
}

function extractTodayHoursLine(weekdayText) {
    if (!Array.isArray(weekdayText) || weekdayText.length === 0) return '';
    const todayIdx = getTodayWeekdayIndex();
    const todayNames = ['月曜日', '火曜日', '水曜日', '木曜日', '金曜日', '土曜日', '日曜日'];
    const targetPrefix = todayNames[todayIdx];
    const matched = weekdayText.find(line => line && line.startsWith(targetPrefix));
    return matched || weekdayText[todayIdx] || weekdayText[0] || '';
}

function buildFallbackGoogleMapsUrl(place, details) {
    if (details && details.googleMapsUrl) return details.googleMapsUrl;
    if (place.googleMapsUrl) return place.googleMapsUrl;
    const coords = getLatLngValues(place.geometry && place.geometry.location);
    const query = [place.nameZh || place.name, place.formatted_address].filter(Boolean).join(' ')
        || (coords ? `${coords.lat},${coords.lng}` : place.name);
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function buildDirectionsUrl(place) {
    const coords = getLatLngValues(place.geometry && place.geometry.location);
    if (coords) {
        return `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}&travelmode=transit`;
    }
    const destQuery = [place.nameZh || place.name, place.formatted_address].filter(Boolean).join(' ');
    return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destQuery)}&travelmode=transit`;
}

async function openSpotPopup(place, marker, { scrollCard = false } = {}) {
    if (!map || !infoWindow || !marker) return;

    const spotKey = getSpotKey(place);
    setSelectedSpotCard(spotKey, { scroll: scrollCard });

    const token = ++activePopupToken;
    const cached = placeDetailsCache.get(spotKey);

    if (cached) {
        infoWindow.setContent(buildPopupContentElement(place, cached, { loading: false }));
        infoWindow.open({ map, anchor: marker });
        return;
    }

    // まずは即座にローディング状態のポップアップを表示
    infoWindow.setContent(buildPopupContentElement(place, null, { loading: true }));
    infoWindow.open({ map, anchor: marker });

    try {
        const details = await fetchGooglePlaceDetails(place);
        if (token !== activePopupToken) return;
        infoWindow.setContent(buildPopupContentElement(place, details, { loading: false }));
        infoWindow.open({ map, anchor: marker });
    } catch (err) {
        console.warn('Google Place details fetch skipped:', err);
        if (token !== activePopupToken) return;
        const fallback = { source: 'fallback' };
        infoWindow.setContent(buildPopupContentElement(place, fallback, { loading: false }));
        infoWindow.open({ map, anchor: marker });
    }
}

async function fetchGooglePlaceDetails(place) {
    const spotKey = getSpotKey(place);
    if (placeDetailsCache.has(spotKey)) {
        return placeDetailsCache.get(spotKey);
    }

    if (!hasPlacesApiAvailable()) {
        const fallback = { source: 'fallback' };
        return fallback;
    }

    const coords = getLatLngValues(place.geometry && place.geometry.location);
    const areaName = getAreaLabel(place.area || inferAreaForSpot(place));
    const searchQuery = [place.nameZh || place.name, place.formatted_address || areaName].filter(Boolean).join(' ');

    // 1) Places API (New) を優先使用
    const Place = google.maps.places && google.maps.places.Place;
    if (Place) {
        try {
            let targetPlace = null;
            const richFields = [
                'id',
                'displayName',
                'formattedAddress',
                'location',
                'rating',
                'userRatingCount',
                'regularOpeningHours',
                'utcOffsetMinutes',
                'photos',
                'googleMapsURI',
                'nationalPhoneNumber',
                'internationalPhoneNumber',
                'websiteURI',
                'priceLevel',
                'businessStatus',
                'editorialSummary'
            ];
            const coreFields = [
                'id',
                'displayName',
                'formattedAddress',
                'location',
                'rating',
                'userRatingCount',
                'regularOpeningHours',
                'utcOffsetMinutes',
                'photos',
                'googleMapsURI',
                'nationalPhoneNumber',
                'businessStatus'
            ];

            const fetchNewPlaceWithFields = async (fields) => {
                if (place.placeId) {
                    const pObj = new Place({ id: place.placeId, requestedLanguage: 'ja' });
                    await pObj.fetchFields({ fields });
                    return pObj;
                }
                if (typeof Place.searchByText === 'function') {
                    const searchReq = {
                        textQuery: searchQuery,
                        fields,
                        language: 'ja',
                        maxResultCount: 3
                    };
                    if (coords) {
                        searchReq.locationBias = { center: coords, radius: 600 };
                    }
                    const { places } = await Place.searchByText(searchReq);
                    if (places && places.length > 0) {
                        return pickClosestCandidate(places, coords, p => p.location);
                    }
                }
                return null;
            };

            try {
                targetPlace = await fetchNewPlaceWithFields(richFields);
            } catch (richErr) {
                console.warn('Rich fields fetch failed, retrying with core fields:', richErr);
                targetPlace = await fetchNewPlaceWithFields(coreFields);
            }

            if (targetPlace) {
                let isOpenNow = null;
                if (typeof targetPlace.isOpen === 'function') {
                    try {
                        const openVal = await targetPlace.isOpen();
                        if (typeof openVal === 'boolean') isOpenNow = openVal;
                    } catch (e) {
                        // ignore isOpen error
                    }
                }

                const photoUrls = Array.isArray(targetPlace.photos)
                    ? targetPlace.photos.slice(0, 5).map(photo => {
                        try {
                            return typeof photo.getURI === 'function'
                                ? photo.getURI({ maxWidth: 480, maxHeight: 300 })
                                : null;
                        } catch (e) {
                            return null;
                        }
                    }).filter(Boolean)
                    : [];

                const weekdayText = (targetPlace.regularOpeningHours && Array.isArray(targetPlace.regularOpeningHours.weekdayDescriptions))
                    ? targetPlace.regularOpeningHours.weekdayDescriptions
                    : [];

                const normalized = {
                    placeId: targetPlace.id || place.placeId || '',
                    displayName: targetPlace.displayName || place.name,
                    address: targetPlace.formattedAddress || place.formatted_address || '',
                    rating: targetPlace.rating || place.rating || null,
                    userRatingCount: targetPlace.userRatingCount || place.user_ratings_total || 0,
                    isOpen: isOpenNow,
                    weekdayText,
                    photos: photoUrls,
                    googleMapsUrl: targetPlace.googleMapsURI || '',
                    phone: targetPlace.nationalPhoneNumber || targetPlace.internationalPhoneNumber || '',
                    website: targetPlace.websiteURI || '',
                    priceLevel: formatPriceLevel(targetPlace.priceLevel),
                    businessStatus: targetPlace.businessStatus || '',
                    editorialSummary: targetPlace.editorialSummary || '',
                    source: 'google'
                };

                if (normalized.placeId) place.placeId = normalized.placeId;
                placeDetailsCache.set(spotKey, normalized);
                return normalized;
            }
        } catch (newErr) {
            console.warn('Places API (New) details fetch failed, falling back to PlacesService:', newErr);
        }
    }

    // 2) レガシー PlacesService フォールバック
    if (placesService) {
        try {
            let placeId = place.placeId || null;
            if (!placeId) {
                const candidates = await new Promise((resolve) => {
                    placesService.textSearch(
                        {
                            query: searchQuery,
                            location: coords || TAIPEI_CENTER,
                            radius: 600
                        },
                        (res, status) => {
                            if (status === google.maps.places.PlacesServiceStatus.OK && res) {
                                resolve(res);
                            } else {
                                resolve([]);
                            }
                        }
                    );
                });
                const best = pickClosestCandidate(candidates, coords, p => p.geometry && p.geometry.location);
                if (best && best.place_id) {
                    placeId = best.place_id;
                }
            }

            if (placeId) {
                const detailRes = await new Promise((resolve, reject) => {
                    placesService.getDetails(
                        {
                            placeId,
                            fields: [
                                'place_id',
                                'name',
                                'formatted_address',
                                'rating',
                                'user_ratings_total',
                                'opening_hours',
                                'photos',
                                'url',
                                'formatted_phone_number',
                                'website',
                                'price_level',
                                'business_status'
                            ]
                        },
                        (res, status) => {
                            if (status === google.maps.places.PlacesServiceStatus.OK && res) {
                                resolve(res);
                            } else {
                                reject(status);
                            }
                        }
                    );
                });

                let isOpenNow = null;
                if (detailRes.opening_hours) {
                    if (typeof detailRes.opening_hours.isOpen === 'function') {
                        const val = detailRes.opening_hours.isOpen();
                        if (typeof val === 'boolean') isOpenNow = val;
                    } else if (typeof detailRes.opening_hours.open_now === 'boolean') {
                        isOpenNow = detailRes.opening_hours.open_now;
                    }
                }

                const photoUrls = Array.isArray(detailRes.photos)
                    ? detailRes.photos.slice(0, 5).map(photo => {
                        try {
                            return photo.getUrl({ maxWidth: 480, maxHeight: 300 });
                        } catch (e) {
                            return null;
                        }
                    }).filter(Boolean)
                    : [];

                const normalized = {
                    placeId,
                    displayName: detailRes.name || place.name,
                    address: detailRes.formatted_address || place.formatted_address || '',
                    rating: detailRes.rating || place.rating || null,
                    userRatingCount: detailRes.user_ratings_total || place.user_ratings_total || 0,
                    isOpen: isOpenNow,
                    weekdayText: (detailRes.opening_hours && Array.isArray(detailRes.opening_hours.weekday_text))
                        ? detailRes.opening_hours.weekday_text
                        : [],
                    photos: photoUrls,
                    googleMapsUrl: detailRes.url || '',
                    phone: detailRes.formatted_phone_number || '',
                    website: detailRes.website || '',
                    priceLevel: formatPriceLevel(detailRes.price_level),
                    businessStatus: detailRes.business_status || '',
                    editorialSummary: '',
                    source: 'google'
                };

                place.placeId = placeId;
                placeDetailsCache.set(spotKey, normalized);
                return normalized;
            }
        } catch (legacyErr) {
            console.warn('Legacy PlacesService getDetails failed:', legacyErr);
        }
    }

    const fallback = { source: 'fallback' };
    placeDetailsCache.set(spotKey, fallback);
    return fallback;
}

function pickClosestCandidate(candidates, targetCoords, locationGetter) {
    if (!Array.isArray(candidates) || candidates.length === 0) return null;
    if (!targetCoords) return candidates[0];

    let best = candidates[0];
    let bestDist = Infinity;
    candidates.forEach(c => {
        const loc = getLatLngValues(locationGetter(c));
        if (!loc) return;
        const d = distanceMeters(targetCoords, loc);
        if (d < bestDist) {
            bestDist = d;
            best = c;
        }
    });
    return best;
}

function buildHoursSectionHtml(details, loading) {
    if (loading) {
        return `
            <div class="gm-popup-hours-box">
                <div class="gm-popup-hours-summary">
                    <i class="ri-time-line" style="color:var(--primary);"></i>
                    <span>Googleマップの営業時間を読み込み中...</span>
                </div>
            </div>
        `;
    }

    const weekdayText = (details && Array.isArray(details.weekdayText)) ? details.weekdayText : [];
    const status = details && details.businessStatus;
    const isOpen = details ? details.isOpen : null;

    let statusPillHtml = '';
    if (status === 'CLOSED_TEMPORARILY') {
        statusPillHtml = '<span class="gm-status-pill closed">臨時休業</span>';
    } else if (status === 'CLOSED_PERMANENTLY') {
        statusPillHtml = '<span class="gm-status-pill closed">閉業</span>';
    } else if (isOpen === true) {
        statusPillHtml = '<span class="gm-status-pill open">営業中</span>';
    } else if (isOpen === false) {
        statusPillHtml = '<span class="gm-status-pill closed">営業時間外</span>';
    }

    if (weekdayText.length === 0 && !statusPillHtml) {
        return `
            <div class="gm-popup-hours-box">
                <div class="gm-popup-hours-summary">
                    <i class="ri-time-line" style="color:#64748B;"></i>
                    <span style="color:#64748B; font-weight:500;">営業時間は「Googleマップ」ボタンから確認できます</span>
                </div>
            </div>
        `;
    }

    const todayLine = extractTodayHoursLine(weekdayText);
    const todayIdx = getTodayWeekdayIndex();
    const listItems = weekdayText.map((line, idx) => {
        const isToday = line === todayLine || idx === todayIdx;
        return `<li class="${isToday ? 'is-today' : ''}">${escapeHtml(line)}</li>`;
    }).join('');

    return `
        <div class="gm-popup-hours-box">
            <div class="gm-popup-hours-summary">
                <i class="ri-time-line" style="color:var(--primary);"></i>
                ${statusPillHtml}
                <span>${escapeHtml(todayLine || '営業時間情報あり')}</span>
            </div>
            ${weekdayText.length > 0 ? `
                <details class="gm-popup-hours-details">
                    <summary>すべての曜日・営業時間を見る</summary>
                    <ul class="gm-popup-hours-list">${listItems}</ul>
                </details>
            ` : ''}
        </div>
    `;
}

function buildPopupContentElement(place, details, { loading = false } = {}) {
    const root = document.createElement('div');
    root.className = 'gm-popup-card';

    const photos = (details && Array.isArray(details.photos)) ? details.photos : [];
    const areaKey = place.area || inferAreaForSpot(place);
    const rating = (details && details.rating) || place.rating;
    const reviewCount = (details && details.userRatingCount) || place.user_ratings_total || 0;
    const address = (details && details.address) || place.formatted_address || '';
    const phone = (details && details.phone) || '';
    const website = (details && details.website) || '';
    const priceLevel = (details && details.priceLevel) || '';
    const desc = place.description || (details && details.editorialSummary) || '';
    const gmapsUrl = buildFallbackGoogleMapsUrl(place, details);
    const routeUrl = buildDirectionsUrl(place);

    let photoSectionHtml = '';
    if (loading) {
        photoSectionHtml = `
            <div class="gm-popup-photo-wrap is-loading">
                <div class="gm-popup-photo-loading">
                    <i class="ri-image-line"></i>
                    <span>Googleマップの写真を取得中...</span>
                </div>
            </div>
        `;
    } else if (photos.length > 0) {
        photoSectionHtml = `
            <div class="gm-popup-photo-wrap">
                <img class="gm-popup-photo" src="${escapeHtml(photos[0])}" alt="${escapeHtml(place.name)}" loading="eager">
                <span class="gm-popup-photo-badge"><i class="ri-google-fill"></i> Googleマップ写真</span>
                ${photos.length > 1 ? `
                    <button type="button" class="gm-popup-photo-nav prev" aria-label="前の写真"><i class="ri-arrow-left-s-line"></i></button>
                    <button type="button" class="gm-popup-photo-nav next" aria-label="次の写真"><i class="ri-arrow-right-s-line"></i></button>
                    <span class="gm-popup-photo-counter">1 / ${photos.length}</span>
                ` : ''}
            </div>
        `;
    }

    const ratingHtml = rating
        ? `
            <div class="gm-popup-rating-row">
                <span class="gm-popup-stars"><i class="ri-star-fill"></i> ${escapeHtml(Number(rating).toFixed(1))}</span>
                ${reviewCount ? `<span class="gm-popup-reviews">(${Number(reviewCount).toLocaleString()}件のクチコミ)</span>` : ''}
                ${priceLevel ? `<span class="gm-popup-price">${escapeHtml(priceLevel)}</span>` : ''}
            </div>
        `
        : '';

    const metaItems = [];
    if (address) {
        metaItems.push(`<div class="gm-popup-meta-item"><i class="ri-map-pin-2-line"></i><span>${escapeHtml(address)}</span></div>`);
    }
    if (phone) {
        metaItems.push(`<div class="gm-popup-meta-item"><i class="ri-phone-line"></i><a href="tel:${escapeHtml(phone)}">${escapeHtml(phone)}</a></div>`);
    }
    if (website) {
        const shortHost = website.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
        metaItems.push(`<div class="gm-popup-meta-item"><i class="ri-global-line"></i><a href="${escapeHtml(website)}" target="_blank" rel="noopener">${escapeHtml(shortHost)}</a></div>`);
    }

    root.innerHTML = `
        ${photoSectionHtml}
        <div class="gm-popup-body">
            <div class="gm-popup-top-badges">
                <span class="category-badge badge-${escapeHtml(place.customCategory)}">${escapeHtml(getCategoryName(place.customCategory))}</span>
                <span class="area-pill-badge"><i class="ri-compass-3-line"></i>${escapeHtml(getAreaShortLabel(areaKey))}</span>
            </div>
            <h3 class="gm-popup-title">${escapeHtml(place.name)}</h3>
            ${place.nameZh && place.nameZh !== place.name ? `<p class="gm-popup-title-zh">${escapeHtml(place.nameZh)}</p>` : ''}
            ${ratingHtml}
            ${buildHoursSectionHtml(details, loading)}
            ${metaItems.length > 0 ? `<div class="gm-popup-meta">${metaItems.join('')}</div>` : ''}
            ${desc ? `<p class="gm-popup-desc">${escapeHtml(desc)}</p>` : ''}
            <div class="gm-popup-actions">
                <button type="button" class="gm-popup-btn primary js-open-detail">
                    <i class="ri-chat-smile-3-line"></i> 詳細・フレーズ
                </button>
                <a class="gm-popup-btn gmaps" href="${escapeHtml(gmapsUrl)}" target="_blank" rel="noopener">
                    <i class="ri-google-fill"></i> Googleマップ
                </a>
                <a class="gm-popup-btn route" href="${escapeHtml(routeUrl)}" target="_blank" rel="noopener">
                    <i class="ri-route-line"></i> 経路
                </a>
            </div>
        </div>
    `;

    // 写真カルーセル操作をバインド
    if (photos.length > 1) {
        let photoIdx = 0;
        const imgEl = root.querySelector('.gm-popup-photo');
        const counterEl = root.querySelector('.gm-popup-photo-counter');
        const prevBtn = root.querySelector('.gm-popup-photo-nav.prev');
        const nextBtn = root.querySelector('.gm-popup-photo-nav.next');

        const updatePhoto = (delta) => {
            photoIdx = (photoIdx + delta + photos.length) % photos.length;
            if (imgEl) imgEl.src = photos[photoIdx];
            if (counterEl) counterEl.textContent = `${photoIdx + 1} / ${photos.length}`;
        };

        if (prevBtn) prevBtn.addEventListener('click', (e) => { e.stopPropagation(); updatePhoto(-1); });
        if (nextBtn) nextBtn.addEventListener('click', (e) => { e.stopPropagation(); updatePhoto(1); });
    }

    const detailBtn = root.querySelector('.js-open-detail');
    if (detailBtn) {
        detailBtn.addEventListener('click', () => {
            openModal(place);
        });
    }

    return root;
}

function renderModalGoogleBlock(place, details) {
    const container = document.getElementById('modal-google-place-block');
    if (!container) return;

    const photos = (details && Array.isArray(details.photos)) ? details.photos : [];
    const weekdayText = (details && Array.isArray(details.weekdayText)) ? details.weekdayText : [];
    const hasOpenInfo = details && (typeof details.isOpen === 'boolean' || details.businessStatus);
    const hasExtra = photos.length > 0 || weekdayText.length > 0 || hasOpenInfo || (details && (details.phone || details.website));

    if (!hasExtra) {
        container.style.display = 'none';
        container.innerHTML = '';
        return;
    }

    const photosHtml = photos.length > 0
        ? `<div class="modal-google-photos">${photos.slice(0, 3).map(url => `<img src="${escapeHtml(url)}" alt="${escapeHtml(place.name)}" loading="lazy">`).join('')}</div>`
        : '';

    const metaLines = [];
    if (details.phone) {
        metaLines.push(`<div class="gm-popup-meta-item"><i class="ri-phone-line"></i><a href="tel:${escapeHtml(details.phone)}">${escapeHtml(details.phone)}</a></div>`);
    }
    if (details.website) {
        const shortHost = details.website.replace(/^https?:\/\//i, '').replace(/\/.*$/, '');
        metaLines.push(`<div class="gm-popup-meta-item"><i class="ri-global-line"></i><a href="${escapeHtml(details.website)}" target="_blank" rel="noopener">${escapeHtml(shortHost)}</a></div>`);
    }

    container.innerHTML = `
        ${photosHtml}
        <div class="modal-google-meta">
            ${buildHoursSectionHtml(details, false)}
            ${metaLines.length > 0 ? `<div class="gm-popup-meta" style="margin-bottom:0;">${metaLines.join('')}</div>` : ''}
        </div>
    `;
    container.style.display = 'block';
}

function normalizeNewPlace(p) {
    const item = {
        placeId: p.id || '',
        name: p.displayName || '',
        nameZh: p.displayName || '',
        formatted_address: p.formattedAddress || '',
        geometry: { location: p.location },
        rating: p.rating,
        user_ratings_total: p.userRatingCount || 0,
        types: p.types || [],
        isCurated: false,
        isUserSaved: false
    };
    item.area = inferAreaForSpot(item);
    return item;
}

// Places API (New) を優先し、利用不可の場合はレガシー PlacesService へフォールバック
async function doTextSearch(request) {
    const Place = google.maps.places && google.maps.places.Place;
    if (Place && typeof Place.searchByText === 'function') {
        try {
            const { places } = await Place.searchByText({
                textQuery: request.query,
                fields: ['id', 'displayName', 'formattedAddress', 'location', 'rating', 'userRatingCount', 'types'],
                locationBias: {
                    center: request.location || TAIPEI_CENTER,
                    radius: request.radius || 10000
                },
                language: 'ja',
                maxResultCount: 20
            });
            return (places || []).map(normalizeNewPlace);
        } catch (newApiErr) {
            console.warn('Places API (New) textSearch failed, falling back to PlacesService:', newApiErr);
        }
    }

    if (!placesService) {
        throw new Error('PlacesService is not available');
    }

    return new Promise((resolve, reject) => {
        placesService.textSearch(request, (results, status) => {
            if (status === google.maps.places.PlacesServiceStatus.OK && results) {
                resolve(results.map(r => {
                    if (r && r.place_id && !r.placeId) r.placeId = r.place_id;
                    if (r && !r.area) r.area = inferAreaForSpot(r);
                    return r;
                }));
            } else if (status === google.maps.places.PlacesServiceStatus.ZERO_RESULTS) {
                resolve([]);
            } else {
                reject(status);
            }
        });
    });
}

function clearMarkers() {
    markers.forEach(m => m.setMap(null));
    markers = [];
}
function clearStallMarkers() {
    stallMarkers.forEach(m => m.setMap(null));
    stallMarkers = [];
}

// ==========================================
// 詳細モーダル
// ==========================================
function initModal() {
    const modal = document.getElementById('detail-modal');
    const closeBtn = document.getElementById('modal-close');

    const closeModal = () => {
        modal.classList.remove('active');
        document.body.style.overflow = '';
    };

    closeBtn.addEventListener('click', closeModal);

    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeModal();
    });

    document.querySelectorAll('.transit-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            if (!currentActiveSpot) return;
            const mode = e.currentTarget.dataset.mode;
            const coords = getLatLngValues(currentActiveSpot.geometry && currentActiveSpot.geometry.location);
            let url = '';
            if (coords) {
                url = `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}&travelmode=${mode}`;
            } else {
                const destQuery = [currentActiveSpot.nameZh || currentActiveSpot.name, currentActiveSpot.formatted_address].filter(Boolean).join(' ');
                url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destQuery)}&travelmode=${mode}`;
            }
            window.open(url, '_blank');
        });
    });

    const gmapsBtn = document.getElementById('modal-open-gmaps');
    if (gmapsBtn) {
        gmapsBtn.addEventListener('click', () => {
            if (!currentActiveSpot) return;
            const cached = placeDetailsCache.get(getSpotKey(currentActiveSpot));
            const url = buildFallbackGoogleMapsUrl(currentActiveSpot, cached);
            window.open(url, '_blank');
        });
    }

    const deleteBtn = document.getElementById('modal-delete-spot');
    if (deleteBtn) {
        deleteBtn.addEventListener('click', () => {
            if (!currentActiveSpot || !currentActiveSpot.isUserSaved) return;
            if (confirm(`「${currentActiveSpot.name}」をマイスポットから削除しますか？`)) {
                const targetId = currentActiveSpot.id;
                closeModal();
                deleteUserSpotById(targetId);
            }
        });
    }
}

function openModal(place) {
    currentActiveSpot = place;

    document.getElementById('modal-title').textContent = place.name;
    document.getElementById('modal-title-zh').textContent = place.nameZh || place.name;
    document.getElementById('modal-address').textContent = place.formatted_address || '住所未登録（下のGoogleマップリンクで確認できます）';

    const descEl = document.getElementById('modal-description');
    if (place.description) {
        descEl.textContent = place.description;
    } else {
        let typesStr = (place.types || []).join(', ').replace(/_/g, ' ');
        descEl.textContent = typesStr || `${getCategoryName(place.customCategory)}のおすすめスポットです。`;
    }

    const badge = document.getElementById('modal-category');
    badge.className = `category-badge badge-${place.customCategory}`;
    badge.textContent = getCategoryName(place.customCategory);

    const areaBadge = document.getElementById('modal-area');
    if (areaBadge) {
        const areaKey = place.area || inferAreaForSpot(place);
        areaBadge.textContent = getAreaLabel(areaKey);
    }

    // Googleマップ詳細（写真・営業時間）をモーダル内にも連携表示
    const spotKey = getSpotKey(place);
    const cachedDetails = placeDetailsCache.get(spotKey);
    if (cachedDetails) {
        renderModalGoogleBlock(place, cachedDetails);
    } else {
        const googleBlock = document.getElementById('modal-google-place-block');
        if (googleBlock) {
            googleBlock.style.display = 'none';
            googleBlock.innerHTML = '';
        }
        if (hasPlacesApiAvailable()) {
            fetchGooglePlaceDetails(place).then(details => {
                if (currentActiveSpot && getSpotKey(currentActiveSpot) === spotKey) {
                    renderModalGoogleBlock(place, details);
                }
            }).catch(() => {});
        }
    }

    const specialtyEl = document.getElementById('modal-specialty');
    if (specialtyEl) {
        const ratingPart = place.rating
            ? `★${place.rating}${place.user_ratings_total ? `（口コミ ${Number(place.user_ratings_total).toLocaleString()}件）` : ''}`
            : '';
        if (place.specialty) {
            specialtyEl.querySelector('span').textContent = ratingPart
                ? `${place.specialty} / ${ratingPart}`
                : place.specialty;
        } else {
            specialtyEl.querySelector('span').textContent = ratingPart || getCategoryName(place.customCategory);
        }
    }

    const phrasesContainer = document.getElementById('modal-phrases');
    phrasesContainer.innerHTML = '';
    const phrasesSource = typeof categoryPhrases !== 'undefined' ? categoryPhrases : {};
    const phrases = phrasesSource[place.phraseType] || phrasesSource.tourist || [];
    phrases.forEach(p => {
        const li = document.createElement('li');
        li.className = 'phrase-item';
        li.innerHTML = `
            <div class="phrase-ja">${escapeHtml(p.ja)}</div>
            <div class="phrase-zh">${escapeHtml(p.zh)}</div>
            <div class="phrase-pinyin">${escapeHtml(p.pinyin)}</div>
        `;
        phrasesContainer.appendChild(li);
    });

    const userActions = document.getElementById('modal-user-actions');
    if (userActions) {
        userActions.style.display = 'flex';
    }
    const deleteBtn = document.getElementById('modal-delete-spot');
    if (deleteBtn) {
        deleteBtn.style.display = place.isUserSaved ? 'inline-flex' : 'none';
    }

    if (map && !mapAuthFailed && place.geometry && place.geometry.location) {
        const coords = getLatLngValues(place.geometry.location);
        if (coords) {
            map.panTo(coords);
            if (map.getZoom() < 16) map.setZoom(16);
        }
    }

    const mapContainer = document.getElementById('modal-nightmarket-map');
    if (place.customCategory === 'nightmarket' && map && !mapAuthFailed && place.geometry && place.geometry.location) {
        mapContainer.style.display = 'block';
        searchAndPlotNightMarketStalls(place.geometry.location);
    } else {
        mapContainer.style.display = 'none';
        clearStallMarkers();
    }

    const modal = document.getElementById('detail-modal');
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}

// ==========================================
// Googleマップ保存地点インポート＆手動追加モーダル
// ==========================================
function openImportModal() {
    const modal = document.getElementById('import-modal');
    if (!modal) return;
    updateSavedCountBadges();
    modal.classList.add('active');
    document.body.style.overflow = 'hidden';
}
window.openImportModal = openImportModal;

function closeImportModal() {
    const modal = document.getElementById('import-modal');
    if (!modal) return;
    modal.classList.remove('active');
    document.body.style.overflow = '';
}

function setImportStatus(type, html) {
    const el = document.getElementById('import-status');
    if (!el) return;
    el.className = `import-status ${type}`;
    el.innerHTML = html;
    el.style.display = 'block';
}

function initImportModal() {
    const openBtn = document.getElementById('open-import-modal');
    const modal = document.getElementById('import-modal');
    const closeBtn = document.getElementById('import-modal-close');
    if (!modal) return;

    if (openBtn) openBtn.addEventListener('click', openImportModal);
    if (closeBtn) closeBtn.addEventListener('click', closeImportModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeImportModal();
    });

    // タブ切り替え
    const tabBtns = modal.querySelectorAll('.import-tab-btn');
    tabBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.tab;
            tabBtns.forEach(b => b.classList.toggle('active', b === btn));
            modal.querySelectorAll('.import-tab-panel').forEach(panel => {
                panel.classList.toggle('active', panel.id === `tab-panel-${target}`);
            });
        });
    });

    // ファイルドロップ＆選択
    const dropZone = document.getElementById('import-drop-zone');
    const fileInput = document.getElementById('import-file-input');

    if (dropZone && fileInput) {
        dropZone.addEventListener('click', () => fileInput.click());
        dropZone.addEventListener('dragover', (e) => {
            e.preventDefault();
            dropZone.classList.add('drag-over');
        });
        dropZone.addEventListener('dragleave', () => {
            dropZone.classList.remove('drag-over');
        });
        dropZone.addEventListener('drop', (e) => {
            e.preventDefault();
            dropZone.classList.remove('drag-over');
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                handleImportFiles(Array.from(e.dataTransfer.files));
            }
        });
        fileInput.addEventListener('change', () => {
            if (fileInput.files && fileInput.files.length > 0) {
                handleImportFiles(Array.from(fileInput.files));
                fileInput.value = '';
            }
        });
    }

    // GitHub永続保存用 saved-spots.json 出力
    const exportBtn = document.getElementById('export-saved-btn');
    if (exportBtn) {
        exportBtn.addEventListener('click', () => {
            const allSaved = getAllActiveSavedRecords();
            if (allSaved.length === 0) {
                setImportStatus('info', '保存できるマイスポットがまだありません。先にGoogleマップのファイルを取り込むか、スポットを追加してください。');
                return;
            }
            const cleanExport = allSaved.map(item => ({
                id: item.id,
                name: item.name,
                nameZh: item.nameZh || item.name,
                category: item.category || 'saved',
                phraseType: item.phraseType || getPhraseTypeForCategory(item.category || 'saved'),
                lat: item.lat,
                lng: item.lng,
                rating: item.rating || null,
                reviews: item.reviews || 0,
                address: item.address || '',
                description: item.description || '',
                specialty: item.specialty || '',
                googleMapsUrl: item.googleMapsUrl || '',
                sourceList: item.sourceList || 'Googleマップ保存済み'
            }));
            const blob = new Blob([JSON.stringify(cleanExport, null, 2)], { type: 'application/json;charset=utf-8' });
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = 'saved-spots.json';
            document.body.appendChild(a);
            a.click();
            a.remove();
            URL.revokeObjectURL(url);
            setImportStatus('success', `<strong>saved-spots.json</strong>（${cleanExport.length}件）をダウンロードしました！<br>このファイルをそのまま GitHub の <code>index.html</code> と同じ場所へアップロードすると、PC・スマホどちらから開いても永続的に読み込まれます。`);
        });
    }

    // ブラウザ保存分の削除
    const clearBtn = document.getElementById('clear-saved-btn');
    if (clearBtn) {
        clearBtn.addEventListener('click', () => {
            if (userSavedSpots.length === 0) {
                setImportStatus('info', 'このブラウザに追加されたスポットはありません。（GitHubの saved-spots.json から読み込んだ分は GitHub 上のファイルを更新してください）');
                return;
            }
            if (confirm(`このブラウザに保存したマイスポット（${userSavedSpots.length}件）を削除しますか？`)) {
                userSavedSpots = [];
                saveUserSavedSpots();
                setImportStatus('info', 'このブラウザに保存されていたマイスポットを削除しました。');
                renderSpots(currentCategory, { skipApiFetch: true });
            }
        });
    }

    // 手動・URL追加フォーム
    initManualAddForm();
}

async function handleImportFiles(files) {
    const taipeiOnlyEl = document.getElementById('import-taipei-only');
    const defaultCategoryEl = document.getElementById('import-default-category');
    const taipeiOnly = taipeiOnlyEl ? taipeiOnlyEl.checked : true;
    const defaultCategory = (defaultCategoryEl && defaultCategoryEl.value) || 'saved';

    setImportStatus('info', `<i class="ri-loader-4-line"></i> ${files.length}件のファイルを読み込んでいます...`);

    let rawItems = [];
    const errors = [];

    for (const file of files) {
        try {
            const text = await file.text();
            const lower = file.name.toLowerCase();
            if (lower.endsWith('.json') || lower.endsWith('.geojson')) {
                rawItems.push(...parseGeoJsonOrBackupJson(text, file.name, defaultCategory));
            } else if (lower.endsWith('.csv')) {
                rawItems.push(...parseTakeoutCsv(text, file.name, defaultCategory));
            } else if (lower.endsWith('.kml')) {
                rawItems.push(...parseKmlFile(text, file.name, defaultCategory));
            } else {
                errors.push(`${file.name}: 未対応のファイル形式です（.json / .csv / .kml に対応）`);
            }
        } catch (err) {
            errors.push(`${file.name}: ${err.message || '読み込みエラー'}`);
        }
    }

    if (rawItems.length === 0) {
        setImportStatus('error', errors.length > 0
            ? errors.map(escapeHtml).join('<br>')
            : '取り込める地点データが見つかりませんでした。');
        return;
    }

    // CSVなど座標がない地点がある場合、Places APIが利用可能なら自動で座標・住所を補完（最大30件）
    const needGeocode = rawItems.filter(item => item.lat === null || item.lng === null);
    let geocodedCount = 0;
    if (needGeocode.length > 0 && hasPlacesApiAvailable()) {
        const limit = Math.min(needGeocode.length, 30);
        setImportStatus('info', `座標が含まれていない地点の位置情報をGoogleマップから自動補完中（最大${limit}件）...`);
        for (let i = 0; i < limit; i++) {
            const item = needGeocode[i];
            try {
                const queryText = taipeiOnly && !looksLikeTaipeiText(item.name + ' ' + item.address)
                    ? `${item.name} 台北`
                    : item.name;
                const rs = await doTextSearch({ query: queryText, location: TAIPEI_CENTER, radius: 25000 });
                if (rs && rs.length > 0) {
                    const hit = rs[0];
                    const coords = getLatLngValues(hit.geometry && hit.geometry.location);
                    if (coords) {
                        item.lat = coords.lat;
                        item.lng = coords.lng;
                        if (!item.address && hit.formatted_address) item.address = hit.formatted_address;
                        if (!item.rating && hit.rating) item.rating = hit.rating;
                        if (!item.reviews && hit.user_ratings_total) item.reviews = hit.user_ratings_total;
                        geocodedCount++;
                    }
                }
            } catch (e) {
                console.warn('Geocode fallback skipped for', item.name, e);
            }
            await new Promise(r => setTimeout(r, 120));
        }
    }

    // 台北エリアフィルタ適用
    let filteredItems = rawItems;
    let skippedOutside = 0;
    if (taipeiOnly) {
        filteredItems = [];
        rawItems.forEach(item => {
            if (item.lat !== null && item.lng !== null) {
                if (isInTaipeiArea(item.lat, item.lng)) {
                    filteredItems.push(item);
                } else {
                    skippedOutside++;
                }
            } else {
                // 座標が取得できなかったCSV行は、明らかに他地域でなければ取り込む（台北関連語 or 判定不能）
                filteredItems.push(item);
            }
        });
    }

    const { added, skippedDup } = addUserSpotsBatch(filteredItems);

    const summaryParts = [`<strong>${added}件</strong> のスポットをマイスポットに追加しました！`];
    if (geocodedCount > 0) summaryParts.push(`位置情報を自動補完: ${geocodedCount}件`);
    if (skippedOutside > 0) summaryParts.push(`台北エリア外をスキップ: ${skippedOutside}件`);
    if (skippedDup > 0) summaryParts.push(`重複をスキップ: ${skippedDup}件`);
    if (errors.length > 0) summaryParts.push(`エラー: ${errors.map(escapeHtml).join(' / ')}`);
    if (lastStorageWarning) {
        summaryParts.push(`<span style="color:#B71C1C;">⚠ ${escapeHtml(lastStorageWarning)}</span>`);
    } else if (added > 0) {
        summaryParts.push(`<small>※ PCやスマホでも消えずに共有するには、下の「GitHub用 saved-spots.json を保存」を押して GitHub にアップロードしてください。</small>`);
    }

    setImportStatus(added > 0 ? 'success' : 'info', summaryParts.join('<br>'));

    if (added > 0) {
        selectCategoryTab('saved');
    }
}

function initManualAddForm() {
    const form = document.getElementById('manual-spot-form');
    const urlInput = document.getElementById('manual-url');
    const lookupBtn = document.getElementById('manual-lookup-btn');
    const lookupMsg = document.getElementById('manual-lookup-msg');

    const nameInput = document.getElementById('manual-name');
    const nameZhInput = document.getElementById('manual-name-zh');
    const catSelect = document.getElementById('manual-category');
    const addrInput = document.getElementById('manual-address');
    const latInput = document.getElementById('manual-lat');
    const lngInput = document.getElementById('manual-lng');
    const noteInput = document.getElementById('manual-note');

    if (!form) return;

    const runAutoLookup = async () => {
        const raw = (urlInput.value || '').trim();
        if (!raw) {
            lookupMsg.textContent = 'GoogleマップのURLまたは店名を入力してください。';
            return;
        }

        const parsed = parseGoogleMapsUrl(raw);
        let filled = false;

        if (parsed.lat !== null && parsed.lng !== null) {
            latInput.value = parsed.lat;
            lngInput.value = parsed.lng;
            filled = true;
        }
        if (parsed.name && !nameInput.value.trim()) {
            nameInput.value = parsed.name;
            if (!nameZhInput.value.trim()) nameZhInput.value = parsed.name;
            filled = true;
        }

        if (parsed.isShortUrl && !filled) {
            lookupMsg.textContent = '短縮URL（maps.app.goo.gl）はブラウザから直接展開できないため、ブラウザで開いた後の長いURLを貼るか、店名を入力して「自動入力」を押してください。';
            return;
        }

        // Places APIが使える場合は住所・正確な座標・店名をさらに自動補完
        const queryForSearch = parsed.name || (!parsed.isUrl ? raw : '');
        if (queryForSearch && hasPlacesApiAvailable()) {
            lookupMsg.textContent = 'Googleマップから店舗情報を検索中...';
            try {
                const rs = await doTextSearch({
                    query: looksLikeTaipeiText(queryForSearch) ? queryForSearch : `${queryForSearch} 台北`,
                    location: TAIPEI_CENTER,
                    radius: 25000
                });
                if (rs && rs.length > 0) {
                    const hit = rs[0];
                    const coords = getLatLngValues(hit.geometry && hit.geometry.location);
                    if (!nameInput.value.trim() && hit.name) nameInput.value = hit.name;
                    if (!nameZhInput.value.trim() && hit.name) nameZhInput.value = hit.name;
                    if (hit.formatted_address) addrInput.value = hit.formatted_address;
                    if (coords && (!latInput.value || !lngInput.value)) {
                        latInput.value = coords.lat;
                        lngInput.value = coords.lng;
                    }
                    lookupMsg.textContent = `「${hit.name}」の住所・座標を自動入力しました！`;
                    return;
                }
            } catch (e) {
                console.warn('Manual lookup failed:', e);
            }
        }

        if (filled) {
            lookupMsg.textContent = 'URLから座標・スポット名を読み取りました！必要に応じてメモを入力して追加してください。';
        } else {
            lookupMsg.textContent = '自動取得できませんでした。下の欄にスポット名や住所を手動入力して追加できます。';
        }
    };

    if (lookupBtn) lookupBtn.addEventListener('click', runAutoLookup);
    if (urlInput) {
        urlInput.addEventListener('paste', () => {
            setTimeout(() => {
                const parsed = parseGoogleMapsUrl(urlInput.value);
                if (parsed.lat !== null || parsed.name) {
                    runAutoLookup();
                }
            }, 50);
        });
    }

    form.addEventListener('submit', (e) => {
        e.preventDefault();
        const name = nameInput.value.trim();
        if (!name) return;

        const rawUrl = urlInput.value.trim();
        const googleMapsUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : '';
        const lat = latInput.value !== '' ? parseFloat(latInput.value) : null;
        const lng = lngInput.value !== '' ? parseFloat(lngInput.value) : null;
        const note = noteInput.value.trim();
        const category = catSelect.value || 'saved';

        const { added } = addUserSpotsBatch([{
            name,
            nameZh: nameZhInput.value.trim() || name,
            category,
            address: addrInput.value.trim(),
            lat: Number.isNaN(lat) ? null : lat,
            lng: Number.isNaN(lng) ? null : lng,
            description: note || 'Googleマップから追加したマイスポットです。',
            specialty: note ? `メモ: ${note}` : '★ マイスポット',
            googleMapsUrl,
            sourceList: '手動追加'
        }]);

        form.reset();
        lookupMsg.textContent = added > 0
            ? `「${name}」をマイスポットに追加しました！`
            : `「${name}」はすでにマイスポットに登録されています。`;

        if (added > 0) {
            closeImportModal();
            selectCategoryTab(category === 'saved' ? 'saved' : category);
        }
    });
}

// ==========================================
// 夜市周辺露店の簡易プロット
// ==========================================
function plotStallMarkers(results) {
    if (map) map.setZoom(18);
    results.forEach(stall => {
        if (!stall.geometry || !stall.geometry.location) return;
        const coords = getLatLngValues(stall.geometry.location);
        if (!coords) return;
        const stallMarker = new google.maps.Marker({
            position: coords,
            map: map,
            icon: {
                path: google.maps.SymbolPath.CIRCLE,
                scale: 5,
                fillColor: '#FFB703',
                fillOpacity: 0.9,
                strokeColor: '#FFFFFF',
                strokeWeight: 2,
            },
            label: {
                text: stall.name ? stall.name.substring(0, 5) : '店',
                color: "#E65100",
                fontSize: "10px",
                fontWeight: "bold"
            },
            title: stall.name
        });
        stallMarkers.push(stallMarker);
    });
}

async function searchAndPlotNightMarketStalls(centerLocation) {
    clearStallMarkers();
    if (!centerLocation || mapAuthFailed) return;
    const coords = getLatLngValues(centerLocation);
    if (!coords) return;

    const Place = google.maps.places && google.maps.places.Place;
    if (Place && typeof Place.searchNearby === 'function') {
        try {
            const { places } = await Place.searchNearby({
                fields: ['displayName', 'location'],
                locationRestriction: {
                    center: coords,
                    radius: 200
                },
                includedPrimaryTypes: ['restaurant', 'fast_food_restaurant', 'cafe', 'bakery', 'meal_takeaway'],
                maxResultCount: 20,
                language: 'ja'
            });
            if (places && places.length > 0) {
                plotStallMarkers(places.map(normalizeNewPlace));
                return;
            }
        } catch (e) {
            console.warn('Places API (New) searchNearby failed, falling back to PlacesService:', e);
        }
    }

    if (!placesService) return;

    const request = {
        location: coords,
        radius: 200,
        type: ['food', 'restaurant']
    };

    placesService.nearbySearch(request, (results, status) => {
        if (status === google.maps.places.PlacesServiceStatus.OK && results) {
            plotStallMarkers(results);
        }
    });
}
