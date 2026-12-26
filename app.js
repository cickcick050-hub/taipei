const categoryPhrases = {
    restaurant: [
      { ja: "メニューをください", zh: "請給我菜單", pinyin: "Qǐng gěi wǒ càidān" },
      { ja: "○○はいくらですか？", zh: "這個多少錢？", pinyin: "Zhège duōshǎo qián?" },
      { ja: "おすすめは何ですか？", zh: "有什麼推薦的嗎？", pinyin: "Yǒu shé me tuījiàn de ma?" },
      { ja: "お会計をお願いします", zh: "我要結帳", pinyin: "Wǒ yào jiézhàng" },
      { ja: "パクチーを抜いてください", zh: "不要香菜", pinyin: "Bùyào xiāngcài" }
    ],
    tourist: [
      { ja: "入場料はいくらですか？", zh: "門票多少錢？", pinyin: "Ménpiào duōshǎo qián?" },
      { ja: "写真を撮ってもいいですか？", zh: "可以拍照嗎？", pinyin: "Kěyǐ pāizhào ma?" },
      { ja: "トイレはどこですか？", zh: "洗手間在哪裡？", pinyin: "Xǐshǒujiān zài nǎlǐ?" },
      { ja: "日本語のパンフレットはありますか？", zh: "有日文導覽手冊嗎？", pinyin: "Yǒu rìwén dǎolǎn shǒucè ma?" }
    ],
    nightmarket: [
      { ja: "○○はいくらですか？", zh: "這個多少錢？", pinyin: "Zhège duōshǎo qián?" },
      { ja: "少し安くしてくれませんか？", zh: "可以算便宜一點嗎？", pinyin: "Kěyǐ suàn piányí yīdiǎn ma?" },
      { ja: "持ち帰りでお願いします", zh: "我要外帶", pinyin: "Wǒ yào wàidài" },
      { ja: "ここで食べます", zh: "內用", pinyin: "Nèiyòng" }
    ]
  };

  // ビブグルマン掲載店（ミシュランガイドサイト指定URLより抜粋）
  const bibGourmandList = [
    "Jhen Pin 台北",
    "Lai Kang Shan 台北",
    "Wang's Broth 台北",
    "Yonghe Chia Hsiang Soy Milk 台北",
    "SÒNG JHAO 台北",
    "Dian Xiao Er (Datong North Road) 台北",
    "San Tung 台北",
    "Mai Mien Yen Tsai 台北",
    "Serenity (Zhongzheng) 台北",
    "Saffron Fine Indian Cuisine 台北",
    "Pàng 台北",
    "Guang Xing Pork Knuckle 台北",
    "Chung Chia Sheng Jian Bao 台北"
  ];

let map;
let placesService;
let markers = [];
let stallMarkers = [];
let currentCategory = 'all';
let currentActiveSpot = null;
let mapAuthFailed = false;

const TAIPEI_CENTER = { lat: 25.0478, lng: 121.5319 };

function escapeHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function showMapAuthErrorGuide() {
    mapAuthFailed = true;
    const currentUrl = window.location.href;
    const isFileProtocol = window.location.protocol === 'file:';
    const originPattern = isFileProtocol
        ? 'http://localhost:8080/*'
        : `${window.location.origin}/*`;

    const spotListContainer = document.getElementById('spot-list');
    if (spotListContainer) {
        spotListContainer.innerHTML = `
            <div class="map-error-box">
                <h3><i class="ri-error-warning-fill"></i> Google Maps API の認証エラーが発生しました</h3>
                <p>お使いのAPIキーの「ウェブサイトの制限（HTTPリファラー）」により、現在のURLからの表示がブロックされています（<code>RefererNotAllowedMapError</code>）。</p>
                <p style="margin-top:0.5rem;">現在のURL: <code>${escapeHtml(currentUrl)}</code></p>
                <ol>
                    ${isFileProtocol ? '<li>HTMLファイルを直接開いています（<code>file://</code>）。同じフォルダの <code>start_app.bat</code> をダブルクリックして <code>http://localhost:8080/</code> で開いてください。</li>' : ''}
                    <li><a href="https://console.cloud.google.com/apis/credentials" target="_blank" rel="noopener">Google Cloud Console（認証情報）</a> で該当のAPIキーを開きます。</li>
                    <li>「アプリケーションの制限」で <code>${escapeHtml(originPattern)}</code> をウェブサイトの許可リストに追加する（または制限を一時的に「なし」にする）と地図が表示されます。</li>
                    <li>あわせて「APIとサービス」で <strong>Maps JavaScript API</strong> と <strong>Places API (New) / Places API</strong> が有効になっていることを確認してください。</li>
                </ol>
            </div>
        `;
    }
}

window.gm_authFailure = function() {
    showMapAuthErrorGuide();
};

window.handleMapsScriptError = function() {
    const mapEl = document.getElementById('map');
    if (mapEl) {
        mapEl.innerHTML = '<div class="map-loading">Google Maps API の読み込みに失敗しました。ネットワーク接続をご確認ください。</div>';
    }
    const spotListContainer = document.getElementById('spot-list');
    if (spotListContainer) {
        spotListContainer.innerHTML = '<div class="map-error-box">Google Maps API スクリプトの読み込みに失敗しました。インターネット接続を確認して再読み込みしてください。</div>';
    }
};

// Initialization logic
document.addEventListener('DOMContentLoaded', () => {
    initFilters();
    initModal();
});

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
        zoom: 13,
        mapTypeControl: false,
        streetViewControl: false,
        fullscreenControl: false,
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

    if (google.maps.places && google.maps.places.PlacesService) {
        placesService = new google.maps.places.PlacesService(map);
    }

    renderSpots(currentCategory);
};

function initFilters() {
    const filterBtns = document.querySelectorAll('.filter-btn');

    filterBtns.forEach(btn => {
        btn.addEventListener('click', (e) => {
            filterBtns.forEach(b => b.classList.remove('active'));
            e.currentTarget.classList.add('active');
            currentCategory = e.currentTarget.dataset.filter;
            renderSpots(currentCategory);
        });
    });
}

// 動的検索
async function renderSpots(category) {
    if (mapAuthFailed) return;
    if (!map) return;

    const spotListContainer = document.getElementById('spot-list');
    spotListContainer.innerHTML = '<p style="padding:1rem;">検索中...</p>';

    clearMarkers();
    clearStallMarkers();

    if (category === 'michelin') {
        spotListContainer.innerHTML = '<p style="padding:1rem;">ビブグルマン掲載店を検索中（複数取得のため少し時間がかかります）...</p>';
        const bounds = new google.maps.LatLngBounds();
        const resultsArray = [];

        for (let i = 0; i < bibGourmandList.length; i++) {
            if (mapAuthFailed) return;
            const queryName = bibGourmandList[i];
            try {
                const rs = await doTextSearch({ query: queryName, location: TAIPEI_CENTER, radius: 15000 });
                if (rs && rs.length > 0) {
                    const place = rs[0];
                    place.customCategory = 'michelin';
                    place.phraseType = 'restaurant';
                    resultsArray.push(place);
                    if (place.geometry && place.geometry.location) {
                        bounds.extend(place.geometry.location);
                    }
                }
            } catch (e) {
                console.warn(e);
            }
            await new Promise(r => setTimeout(r, 200));
        }

        if (mapAuthFailed) return;
        spotListContainer.innerHTML = '';
        if (resultsArray.length === 0) {
            spotListContainer.innerHTML = '<p style="padding:1rem;">店舗が見つかりませんでした。Places API が有効になっているかご確認ください。</p>';
            return;
        }

        renderResultItems(resultsArray, spotListContainer);
        if (map && !bounds.isEmpty()) {
            map.fitBounds(bounds);
        }

    } else {
        let query = "台北 観光名所";
        if (category === 'highRated') query = "台北 飲食店";
        else if (category === 'nightmarket') query = "台北 夜市";

        const request = {
            query: query,
            location: TAIPEI_CENTER,
            radius: 10000
        };

        try {
            let rs = await doTextSearch(request);
            if (mapAuthFailed) return;
            spotListContainer.innerHTML = '';

            if (category === 'highRated') {
                rs = rs.filter(r => r.rating && r.rating >= 3.5);
            }
            rs = rs.slice(0, 20);

            if (rs.length === 0) {
                spotListContainer.innerHTML = '<p style="padding:1rem;">一致するスポットが見つかりません。</p>';
                return;
            }

            const bounds = new google.maps.LatLngBounds();
            rs.forEach(place => {
                place.customCategory = category === 'all' ? 'tourist' : category;
                if (place.customCategory === 'highRated') place.phraseType = 'restaurant';
                else if (place.customCategory === 'nightmarket') place.phraseType = 'nightmarket';
                else place.phraseType = 'tourist';

                if (place.geometry && place.geometry.location) {
                    bounds.extend(place.geometry.location);
                }
            });

            renderResultItems(rs, spotListContainer);

            if (map && !bounds.isEmpty()) {
                map.fitBounds(bounds);
                const listener = google.maps.event.addListener(map, "idle", function() {
                    if (map.getZoom() > 16) map.setZoom(16);
                    google.maps.event.removeListener(listener);
                });
            }

        } catch (e) {
            if (mapAuthFailed) return;
            console.error('Search error:', e);
            spotListContainer.innerHTML = `<div class="map-error-box">検索エラーが発生しました（${escapeHtml(e)}）。Google Cloud Console で Places API (New) または Places API が有効になっているかご確認ください。</div>`;
        }
    }
}

function normalizeNewPlace(p) {
    return {
        name: p.displayName || '',
        formatted_address: p.formattedAddress || '',
        geometry: { location: p.location },
        rating: p.rating,
        user_ratings_total: p.userRatingCount || 0,
        types: p.types || []
    };
}

// Places API (New) を優先し、利用不可の場合はレガシー PlacesService へフォールバック
async function doTextSearch(request) {
    const Place = google.maps.places && google.maps.places.Place;
    if (Place && typeof Place.searchByText === 'function') {
        try {
            const { places } = await Place.searchByText({
                textQuery: request.query,
                fields: ['displayName', 'formattedAddress', 'location', 'rating', 'userRatingCount', 'types'],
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
                resolve(results);
            } else if (status === google.maps.places.PlacesServiceStatus.ZERO_RESULTS) {
                resolve([]);
            } else {
                reject(status);
            }
        });
    });
}

function renderResultItems(places, container) {
    places.forEach(place => {
        const card = document.createElement('div');
        card.className = 'spot-card';
        card.innerHTML = `
            <div class="spot-card-header">
                <div>
                    <h3 class="spot-title">${escapeHtml(place.name)}</h3>
                    <p class="spot-title-zh">${escapeHtml(place.formatted_address || '')}</p>
                </div>
                <span class="category-badge badge-${place.customCategory}">${getCategoryName(place.customCategory)}</span>
            </div>
            <p class="spot-info">クチコミ数: ${place.user_ratings_total || 0}件</p>
            <div class="card-footer">
                ${place.rating ? `<span class="card-rating"><i class="ri-star-fill"></i> ${place.rating}</span>` : '<span></span>'}
                <button class="view-btn">詳細を見る <i class="ri-arrow-right-line"></i></button>
            </div>
        `;

        card.addEventListener('click', () => openModal(place));
        container.appendChild(card);

        if (map && place.geometry && place.geometry.location) {
            const marker = new google.maps.Marker({
                position: place.geometry.location,
                map: map,
                title: place.name,
                animation: google.maps.Animation.DROP
            });

            marker.addListener('click', () => {
                openModal(place);
            });

            markers.push(marker);
        }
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

function getCategoryName(category) {
    switch (category) {
        case 'highRated': return '高評価店';
        case 'michelin': return 'ミシュラン';
        case 'tourist': return '観光スポット';
        case 'nightmarket': return '夜市';
        default: return 'おすすめ';
    }
}

function getLatLngValues(loc) {
    if (!loc) return null;
    const lat = typeof loc.lat === 'function' ? loc.lat() : loc.lat;
    const lng = typeof loc.lng === 'function' ? loc.lng() : loc.lng;
    return { lat, lng };
}

// Modal logic
function initModal() {
    const modal = document.getElementById('detail-modal');
    const closeBtn = document.getElementById('modal-close');

    closeBtn.addEventListener('click', () => {
        modal.classList.remove('active');
        document.body.style.overflow = '';
    });

    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            modal.classList.remove('active');
            document.body.style.overflow = '';
        }
    });

    document.querySelectorAll('.transit-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            if (!currentActiveSpot || !currentActiveSpot.geometry) return;
            const coords = getLatLngValues(currentActiveSpot.geometry.location);
            if (!coords) return;
            const mode = e.currentTarget.dataset.mode;
            const url = `https://www.google.com/maps/dir/?api=1&destination=${coords.lat},${coords.lng}&travelmode=${mode}`;
            window.open(url, '_blank');
        });
    });
}

function openModal(place) {
    currentActiveSpot = place;

    document.getElementById('modal-title').textContent = place.name;
    document.getElementById('modal-title-zh').textContent = place.name;
    document.getElementById('modal-address').textContent = place.formatted_address || '';

    let typesStr = (place.types || []).join(', ');
    typesStr = typesStr.replace(/_/g, ' ');
    document.getElementById('modal-description').textContent = typesStr;

    const badge = document.getElementById('modal-category');
    badge.className = `category-badge badge-${place.customCategory}`;
    badge.textContent = getCategoryName(place.customCategory);

    const specialtyEl = document.getElementById('modal-specialty');
    if (specialtyEl) {
        specialtyEl.querySelector('span').textContent =
            `評価: ${place.rating || 'N/A'} (口コミ ${place.user_ratings_total || 0}件)`;
    }

    const phrasesContainer = document.getElementById('modal-phrases');
    phrasesContainer.innerHTML = '';
    const phrases = categoryPhrases[place.phraseType] || categoryPhrases['tourist'];
    phrases.forEach(p => {
        const li = document.createElement('li');
        li.className = 'phrase-item';
        li.innerHTML = `
            <div class="phrase-ja">${p.ja}</div>
            <div class="phrase-zh">${p.zh}</div>
            <div class="phrase-pinyin">${p.pinyin}</div>
        `;
        phrasesContainer.appendChild(li);
    });

    if (map && place.geometry && place.geometry.location) {
        map.panTo(place.geometry.location);
        if (map.getZoom() < 16) map.setZoom(16);
    }

    const mapContainer = document.getElementById('modal-nightmarket-map');
    if (place.customCategory === 'nightmarket') {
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

function plotStallMarkers(results) {
    if (map) map.setZoom(18);
    results.forEach(stall => {
        if (!stall.geometry || !stall.geometry.location) return;
        const stallMarker = new google.maps.Marker({
            position: stall.geometry.location,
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

    const Place = google.maps.places && google.maps.places.Place;
    if (Place && typeof Place.searchNearby === 'function') {
        try {
            const { places } = await Place.searchNearby({
                fields: ['displayName', 'location'],
                locationRestriction: {
                    center: centerLocation,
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
        location: centerLocation,
        radius: 200,
        type: ['food', 'restaurant']
    };

    placesService.nearbySearch(request, (results, status) => {
        if (status === google.maps.places.PlacesServiceStatus.OK && results) {
            plotStallMarkers(results);
        }
    });
}
