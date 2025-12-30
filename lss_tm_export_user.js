// ==UserScript==
// @name         LSS Vehicle Classes Exporter
// @namespace    https://leitstellenspiel.de/
// @version      0.1
// @description  Exportiert eine Liste aller Fahrzeugtypen mit Kategorien und den zugehörigen Einsatzanforderungsklassen.
// @match        *://*.leitstellenspiel.de/*
// @match        *://leitstellenspiel.de/*
// @grant        GM_xmlhttpRequest
// @grant        GM_download
// @grant        GM_notification
// @connect      api.lss-manager.de
// ==/UserScript==

/*
 * Dieses Tampermonkey‑Script ruft die öffentlich zugänglichen JSON‑APIs von
 * LSS‑Manager ab, um eine CSV‑Datei zu generieren, die jeden
 * Fahrzeugtyp zusammen mit dessen Kategorie, Unterkategorie und einer
 * heuristisch abgeleiteten Liste von Einsatzanforderungsklassen
 * enthält.  Die Klassenzuordnung basiert auf Übersetzungen der
 * Anforderungen aus dem Einsatzkatalog sowie Namensmustern der
 * Fahrzeuge.  Weitere Details zur Funktionsweise der APIs finden sich
 * im Leitstellenspiel‑Forum und der LSS‑Manager‑Dokumentation【299988765716103†L0-L21】【931931122364965†L59-L116】.
 */

(function () {
    'use strict';

    const lang = 'de_DE';
    const baseUrl = `https://api.lss-manager.de/${lang}`;

    // Hilfsfunktion zum Abruf von JSON per GM_xmlhttpRequest
    function fetchJSON(url) {
        return new Promise((resolve, reject) => {
            GM_xmlhttpRequest({
                method: 'GET',
                url: url,
                headers: {
                    'Accept': 'application/json',
                    'User-Agent': 'Mozilla/5.0 (Tampermonkey LSS export)'
                },
                onload: function (response) {
                    try {
                        const data = JSON.parse(response.responseText);
                        resolve(data);
                    } catch (e) {
                        reject(e);
                    }
                },
                onerror: function (err) {
                    reject(err);
                }
            });
        });
    }

    // Erzeugt eine Abbildung von Fahrzeug‑ID zu (Kategorie, Unterkategorie)
    function buildCategoryMapping(categoriesData) {
        const mapping = {};
        Object.keys(categoriesData).forEach(catName => {
            const cat = categoriesData[catName];
            const vehicles = cat.vehicles || {};
            Object.keys(vehicles).forEach(subcatName => {
                vehicles[subcatName].forEach(id => {
                    if (!(id in mapping)) {
                        mapping[id] = [catName, subcatName];
                    }
                });
            });
        });
        return mapping;
    }

    // Teilt eine Übersetzungszeichenkette in einzelne Suchmuster auf
    function parseSynonyms(text) {
        // Klammern entfernen
        const cleaned = text.replace(/\([^)]*\)/g, '');
        return cleaned.split(/\s*\|\s*|\s+oder\s+|,\s*/).map(s => s.trim()).filter(Boolean);
    }

    // Erzeugt ein Mapping von Einsatzanforderungsklassen zu Fahrzeug‑IDs
    function deriveClassMapping(requirementsTrans, vehiclesData, categoryMapping) {
        const lowerCaptions = {};
        Object.keys(vehiclesData).forEach(idStr => {
            if (/^\d+$/.test(idStr)) {
                lowerCaptions[parseInt(idStr, 10)] = (vehiclesData[idStr].caption || '').toLowerCase();
            }
        });
        const classMapping = {};
        for (const clsName in requirementsTrans) {
            const translation = requirementsTrans[clsName];
            const synonyms = parseSynonyms(String(translation));
            let matchedIds = [];
            if (clsName === 'firetrucks') {
                // Löschfahrzeuge, Tanklöschfahrzeuge und Werkfeuerwehr
                Object.keys(categoryMapping).forEach(id => {
                    const [cat, sub] = categoryMapping[id];
                    if (cat === 'Feuerwehr' && ['Löschfahrzeuge', 'Tanklöschfahrzeuge', 'Werkfeuerwehr'].includes(sub)) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'platform_trucks') {
                const patterns = ['dlk', 'drehleiter', 'tm ', 'teleskopmast', 'rettungstreppe', 'ulf mit'];
                Object.keys(lowerCaptions).forEach(id => {
                    const caption = lowerCaptions[id];
                    if (patterns.some(p => caption.includes(p))) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'battalion_chief_vehicles') {
                Object.keys(lowerCaptions).forEach(id => {
                    const caption = lowerCaptions[id];
                    if (caption.startsWith('elw 1')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'mobile_command_vehicles') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('elw 2')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'heavy_rescue_vehicles') {
                Object.keys(lowerCaptions).forEach(id => {
                    const caption = lowerCaptions[id];
                    if (caption.startsWith('rw') || caption.includes('rüst') || caption.includes('mzgw sb')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'hazmat_vehicles') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('gw-gefahrgut')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'hazmat_dekon') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('dekon-p')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'gwmess') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('gw-messtechnik')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'gwoil') {
                Object.keys(lowerCaptions).forEach(id => {
                    const cap = lowerCaptions[id];
                    if (cap.includes('gw-öl') || cap === 'gw-a') {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'fwk') {
                Object.keys(lowerCaptions).forEach(id => {
                    const cap = lowerCaptions[id];
                    if (cap.includes('fwk') || cap.includes('kran')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'water_tankers') {
                Object.keys(lowerCaptions).forEach(id => {
                    const cap = lowerCaptions[id];
                    if (cap.startsWith('sw') || cap.includes('schlauch') || cap.includes('tankwagen') || cap.includes('gtlf') || cap.includes('ptlf') || cap.startsWith('slf')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'water_damage_pump') {
                Object.keys(lowerCaptions).forEach(id => {
                    const cap = lowerCaptions[id];
                    if ((cap.includes('mlw') && cap.includes('wasser')) || cap.includes('anh swpu')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'ambulances') {
                // Kategorie: Rettungsdienstfahrzeuge und KTW
                Object.keys(categoryMapping).forEach(id => {
                    const [cat, sub] = categoryMapping[id];
                    if (cat === 'Rettungsdienst' && (sub === 'Rettungsdienstfahrzeuge' || sub === 'KTW')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
                // zusätzliche Abkürzungen im Namen
                Object.keys(lowerCaptions).forEach(id => {
                    const cap = lowerCaptions[id];
                    if (['rtw', 'nef', 'ktw', 'grtw', 'naw', 'itw'].some(w => cap.includes(w))) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'police_cars') {
                Object.keys(lowerCaptions).forEach(id => {
                    const cap = lowerCaptions[id];
                    if (cap.includes('fustw') || cap.includes('fu stw') || cap.includes('funkstreifenwagen') || cap.includes('fustw (dgl)')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'police_motorcycle') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('polizeimotorrad')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'police_helicopters') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('polizeihubschrauber')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'k9') {
                Object.keys(lowerCaptions).forEach(id => {
                    const cap = lowerCaptions[id];
                    if (cap.includes('dhuf')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'sek') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].startsWith('sek')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'mek') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].startsWith('mek')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'gw_san') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('gw-san')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'drone') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('drohne')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'diver_units') {
                Object.keys(lowerCaptions).forEach(id => {
                    const cap = lowerCaptions[id];
                    if (cap.includes('taucher') || cap.includes('tauchkraftwagen')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'height_rescue_units') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('höhenrettung')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'coastal_boat_large') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('seenotrettungskreuzer')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else if (clsName === 'coastal_helicopter') {
                Object.keys(lowerCaptions).forEach(id => {
                    if (lowerCaptions[id].includes('hubschrauber (seenotrettung)')) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            } else {
                // Fallback: suche jedes Synonym im Namen
                Object.keys(lowerCaptions).forEach(id => {
                    const caption = lowerCaptions[id];
                    if (synonyms.some(s => caption.includes(s.toLowerCase()))) {
                        matchedIds.push(parseInt(id, 10));
                    }
                });
            }
            if (matchedIds.length > 0) {
                classMapping[clsName] = Array.from(new Set(matchedIds)).sort((a, b) => a - b);
            }
        }
        return classMapping;
    }

    // Baut den CSV‑String aus allen Fahrzeugen
    function buildCSV(vehiclesData, categoryMapping, classMapping) {
        const header = ['id', 'caption', 'category', 'subcategory', 'credits', 'coins', 'staff_min', 'staff_max', 'vehicle_classes', 'additional_fields'];
        const rows = [header.join(',')];
        Object.keys(vehiclesData).forEach(idStr => {
            if (!/^\d+$/.test(idStr)) return;
            const id = parseInt(idStr, 10);
            const v = vehiclesData[idStr];
            const catInfo = categoryMapping[id];
            const category = catInfo ? catInfo[0] : 'Unknown';
            const subcategory = catInfo ? catInfo[1] : 'Unknown';
            const staff = v.staff ? v.staff : { min: v.minPersonnel, max: v.maxPersonnel };
            const classes = [];
            Object.keys(classMapping).forEach(cls => {
                if (classMapping[cls].includes(id)) {
                    classes.push(cls);
                }
            });
            // Zusammenstellen der Zusatzfelder
            const known = new Set(['caption', 'color', 'credits', 'coins', 'staff', 'icon', 'possibleBuildings', 'waterTank', 'pumpCapacity', 'pumpType', 'foamTank', 'minPersonnel', 'maxPersonnel', 'wtank', 'pumpcap', 'ftank', 'schooling', 'special', 'waterBonus', 'equipmentCapacity', 'isTrailer', 'tractiveVehicles']);
            const additional = {};
            Object.keys(v).forEach(key => {
                if (!known.has(key)) {
                    additional[key] = v[key];
                }
            });
            const row = [
                id,
                '"' + (v.caption || '').replace(/"/g, '""') + '"',
                '"' + category + '"',
                '"' + subcategory + '"',
                v.credits || '',
                v.coins || '',
                staff && staff.min !== undefined ? staff.min : '',
                staff && staff.max !== undefined ? staff.max : '',
                '"' + classes.join(';') + '"',
                '"' + JSON.stringify(additional).replace(/"/g, '""') + '"'
            ].join(',');
            rows.push(row);
        });
        return rows.join('\n');
    }

    // Führt den Exportvorgang durch und lädt die CSV herunter
    async function runExport() {
        try {
            const vehiclesData = await fetchJSON(`${baseUrl}/vehicles`);
            const categoriesData = await fetchJSON(`${baseUrl}/vehicleCategories`);
            const missionsData = await fetchJSON(`${baseUrl}/einsaetze`);
            const categoryMapping = buildCategoryMapping(categoriesData);
            const requirementsTrans = missionsData.requirements || {};
            const classMapping = deriveClassMapping(requirementsTrans, vehiclesData, categoryMapping);
            const csvContent = buildCSV(vehiclesData, categoryMapping, classMapping);
            const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
            const url = URL.createObjectURL(blob);
            GM_download({
                url: url,
                name: `vehicles_with_classes_${lang}.csv`,
                saveAs: true,
            });
            GM_notification({
                text: 'Fahrzeugliste wurde exportiert.',
                timeout: 5000,
                title: 'LSS Fahrzeugexport',
            });
        } catch (err) {
            console.error('Fehler beim Export:', err);
            GM_notification({
                text: `Fehler: ${err}`,
                timeout: 10000,
                title: 'LSS Fahrzeugexport',
            });
        }
    }

    // Fügt einen Button zum Seitenende hinzu, um den Export zu starten
    function createExportButton() {
        const btn = document.createElement('button');
        btn.textContent = 'Fahrzeugliste exportieren';
        btn.style.position = 'fixed';
        btn.style.bottom = '10px';
        btn.style.right = '10px';
        btn.style.zIndex = 10000;
        btn.style.padding = '8px 12px';
        btn.style.backgroundColor = '#007bff';
        btn.style.color = '#fff';
        btn.style.border = 'none';
        btn.style.borderRadius = '4px';
        btn.style.cursor = 'pointer';
        btn.addEventListener('click', () => {
            btn.disabled = true;
            btn.textContent = 'Exportiere...';
            runExport().finally(() => {
                btn.disabled = false;
                btn.textContent = 'Fahrzeugliste exportieren';
            });
        });
        document.body.appendChild(btn);
    }

    // Warten bis die Seite geladen ist
    if (document.readyState === 'complete' || document.readyState === 'interactive') {
        createExportButton();
    } else {
        document.addEventListener('DOMContentLoaded', createExportButton);
    }

})();