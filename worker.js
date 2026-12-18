'use strict';

const fs = require('fs');
const path = require('path');
const { spawn, execSync } = require('child_process');
const axios = require('axios');
const { google } = require('googleapis');

const JOB_ID = process.env.JOB_ID;
const CALLBACK_BASE = (process.env.CALLBACK_BASE || '').replace(/\/+$/, '');
const JOB_TOKEN = process.env.JOB_TOKEN;
const GH_RUN_URL = process.env.GH_RUN_URL || '';

const WORK_DIR = path.resolve('./work');
fs.mkdirSync(WORK_DIR, { recursive: true });

const LANG_NAMES = {
    eng: 'English', en: 'English', hin: 'Hindi', hi: 'Hindi',
    ben: 'Bengali', bn: 'Bengali', tam: 'Tamil', ta: 'Tamil',
    tel: 'Telugu', te: 'Telugu', mal: 'Malayalam', ml: 'Malayalam',
    kan: 'Kannada', kn: 'Kannada', mar: 'Marathi', mr: 'Marathi',
    pan: 'Punjabi', pa: 'Punjabi', urd: 'Urdu', ur: 'Urdu',
    jpn: 'Japanese', ja: 'Japanese', kor: 'Korean', ko: 'Korean',
    chi: 'Chinese', zho: 'Chinese', zh: 'Chinese', spa: 'Spanish', es: 'Spanish',
    fre: 'French', fra: 'French', fr: 'French', ger: 'German', deu: 'German', de: 'German',
    ara: 'Arabic', ar: 'Arabic', rus: 'Russian', ru: 'Russian',
    por: 'Portuguese', pt: 'Portuguese', ita: 'Italian', it: 'Italian',
    tur: 'Turkish', tr: 'Turkish', ind: 'Indonesian', id: 'Indonesian',
    hun: 'Hungarian', hu: 'Hungarian', tha: 'Thai', th: 'Thai',
    vie: 'Vietnamese', vi: 'Vietnamese', pol: 'Polish', pl: 'Polish',
    dut: 'Dutch', nld: 'Dutch', nl: 'Dutch', per: 'Persian', fas: 'Persian', fa: 'Persian',
    guj: 'Gujarati', gu: 'Gujarati', nep: 'Nepali', ne: 'Nepali',
    ukr: 'Ukrainian', uk: 'Ukrainian', rum: 'Romanian', ron: 'Romanian', ro: 'Romanian',
    cze: 'Czech', ces: 'Czech', cs: 'Czech', gre: 'Greek', ell: 'Greek', el: 'Greek',
    heb: 'Hebrew', he: 'Hebrew', swe: 'Swedish', sv: 'Swedish',
    nor: 'Norwegian', nob: 'Norwegian', nno: 'Norwegian', no: 'Norwegian',
    dan: 'Danish', da: 'Danish', fin: 'Finnish', fi: 'Finnish',
    may: 'Malay', msa: 'Malay', ms: 'Malay', fil: 'Filipino', tgl: 'Tagalog', tl: 'Tagalog',
    srp: 'Serbian', sr: 'Serbian', hrv: 'Croatian', hr: 'Croatian',
    bul: 'Bulgarian', bg: 'Bulgarian', slo: 'Slovak', slk: 'Slovak', sk: 'Slovak',
    slv: 'Slovenian', sl: 'Slovenian', cat: 'Catalan', ca: 'Catalan',
    lat: 'Latin', la: 'Latin', swa: 'Swahili', sw: 'Swahili',
    ice: 'Icelandic', isl: 'Icelandic', is: 'Icelandic',
    lit: 'Lithuanian', lt: 'Lithuanian', lav: 'Latvian', lv: 'Latvian',
    est: 'Estonian', et: 'Estonian', geo: 'Georgian', kat: 'Georgian', ka: 'Georgian',
    arm: 'Armenian', hye: 'Armenian', hy: 'Armenian', aze: 'Azerbaijani', az: 'Azerbaijani',
    kaz: 'Kazakh', kk: 'Kazakh', uzb: 'Uzbek', uz: 'Uzbek',
    sin: 'Sinhala', si: 'Sinhala', mya: 'Burmese', bur: 'Burmese', my: 'Burmese',
    khm: 'Khmer', km: 'Khmer', lao: 'Lao', lo: 'Lao',
    amh: 'Amharic', am: 'Amharic', afr: 'Afrikaans', af: 'Afrikaans',
    gle: 'Irish', ga: 'Irish', wel: 'Welsh', cym: 'Welsh', cy: 'Welsh',
    alb: 'Albanian', sqi: 'Albanian', sq: 'Albanian', mac: 'Macedonian', mkd: 'Macedonian', mk: 'Macedonian',
    bos: 'Bosnian', bs: 'Bosnian', mon: 'Mongolian', mn: 'Mongolian',
    ori: 'Oriya', or: 'Oriya', asm: 'Assamese', as: 'Assamese', bho: 'Bhojpuri'
};

let _langIntl = null;
function langDisplayName(code) {
    if (!code) return '';
    const c = String(code).toLowerCase().trim();
    if (c === 'und' || c === 'unknown' || c === 'mul' || c === 'zxx') return '';
    if (LANG_NAMES[c]) return LANG_NAMES[c];
    try {
        if (!_langIntl && typeof Intl !== 'undefined' && Intl.DisplayNames) {
            _langIntl = new Intl.DisplayNames(['en'], { type: 'language' });
        }
        if (_langIntl && /^[a-z]{2,3}$/.test(c)) {
            const name = _langIntl.of(c);
            if (name && name.toLowerCase() !== c) return name;
        }
    } catch {}
    return c.toUpperCase();
}

async function report(payload) {
    try {
        await axios.post(
            `${CALLBACK_BASE}/api/github/worker/callback/${JOB_ID}?token=${encodeURIComponent(JOB_TOKEN)}`,
            { ...payload, runUrl: GH_RUN_URL },
            { timeout: 15000 }
        );
    } catch (e) {
        console.error('[CALLBACK WARN]', e.message);
    }
}

function runCmd(bin, args, onOutput = null) {
    return new Promise((resolve, reject) => {
        const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
        let out = '', err = '';
        proc.stdout.on('data', d => {
            const s = d.toString();
            out += s;
            if (onOutput) onOutput(s);
        });
        proc.stderr.on('data', d => {
            const s = d.toString();
            err += s;
            if (onOutput) onOutput(s);
        });
        proc.on('close', code => {
            if (code === 0) resolve({ out, err });
            else {
                const detail = (err.trim() || out.trim()).slice(-500);
                reject(new Error(`${bin} exited with code ${code}: ${detail}`));
            }
        });
        proc.on('error', reject);
    });
}

function getGDriveAuth(gdrive) {
    if (gdrive?.authType === 'service_account' && gdrive.serviceAccountJson) {
        const creds = typeof gdrive.serviceAccountJson === 'string'
            ? JSON.parse(gdrive.serviceAccountJson)
            : gdrive.serviceAccountJson;
        return new google.auth.GoogleAuth({
            credentials: creds,
            scopes: ['https://www.googleapis.com/auth/drive']
        });
    }
    const oauth2 = new google.auth.OAuth2(gdrive.clientId, gdrive.clientSecret);
    oauth2.setCredentials({ refresh_token: gdrive.refreshToken });
    return oauth2;
}

function extractGDriveFileId(url) {
    if (!/drive\.google\.com|docs\.google\.com|drive\.usercontent\.google\.com/i.test(url)) {
        return null;
    }
    const m1 = url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (m1) return m1[1];
    const m2 = url.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (m2) return m2[1];
    return null;
}

async function downloadInput(url, gdrive) {
    // 1. Google Drive via API if credentials exist
    const gdId = extractGDriveFileId(url);
    if (gdId && gdrive?.connected) {
        try {
            console.log('[DL] Downloading from Google Drive API:', gdId);
            const auth = getGDriveAuth(gdrive);
            const drive = google.drive({ version: 'v3', auth });
            const meta = await drive.files.get({ fileId: gdId, fields: 'name,size', supportsAllDrives: true });
            const dest = path.join(WORK_DIR, meta.data.name || `input_${gdId}.mkv`);
            const res = await drive.files.get({ fileId: gdId, alt: 'media', supportsAllDrives: true }, { responseType: 'stream' });
            const totalBytes = Number(meta.data.size || 0);
            let dlBytes = 0, lastReport = 0;
            await new Promise((resolve, reject) => {
                const ws = fs.createWriteStream(dest);
                res.data.on('data', chunk => {
                    dlBytes += chunk.length;
                    const now = Date.now();
                    if (now - lastReport > 2000 && totalBytes > 0) {
                        lastReport = now;
                        const pct = Math.min(44, 15 + Math.round((dlBytes / totalBytes) * 29));
                        report({ status: 'downloading', progress: pct, step: `Downloading from GDrive (${Math.round((dlBytes / totalBytes) * 100)}%)...` });
                    }
                });
                res.data.pipe(ws);
                ws.on('finish', resolve);
                ws.on('error', reject);
            });
            return dest;
        } catch (e) {
            console.warn('[DL] GDrive API failed, falling back to gdown:', e.message);
        }
    }

    if (gdId) {
        console.log('[DL] Downloading via gdown:', gdId);
        await runCmd('gdown', [url, '-O', WORK_DIR + '/']);
        const files = fs.readdirSync(WORK_DIR).filter(f => !f.endsWith('.png') && !f.endsWith('.xml') && !f.endsWith('.srt'));
        if (files.length > 0) return path.join(WORK_DIR, files[0]);
    }

    // 2. Direct HTTP / aria2c (cap Google URLs to 4 connections to avoid HTTP 429)
    try {
        console.log('[DL] Trying aria2c for:', url);
        const isGoogleDl = /googleusercontent.com|drive.google.com/i.test(url);
        await runCmd('aria2c', [
            '-x', isGoogleDl ? '4' : '16',
            '-s', isGoogleDl ? '4' : '16',
            '-k', '1M',
            '--max-tries=5',
            isGoogleDl ? '--retry-wait=5' : '--retry-wait=3',
            '--connect-timeout=20',
            '--check-certificate=false',
            '--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0 Safari/537.36',
            '-d', WORK_DIR,
            url
        ]);
        const files = fs.readdirSync(WORK_DIR).filter(f => !f.endsWith('.png') && !f.endsWith('.xml') && !f.endsWith('.srt'));
        if (files.length > 0) {
            const p = path.join(WORK_DIR, files[0]);
            if (fs.statSync(p).size > 100000) return p;
            fs.unlinkSync(p);
        }
    } catch (e) {
        console.warn('[DL] aria2c failed, trying yt-dlp:', e.message);
    }

    // 3. yt-dlp fallback (supports streaming/embed/hoster links)
    console.log('[DL] Trying yt-dlp for:', url);
    await runCmd('yt-dlp', [
        '--no-warnings',
        '--retries', '5',
        '--retry-sleep', '3',
        '--user-agent', 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        '--trim-filenames', '150',
        '-f', 'bestvideo+bestaudio/best',
        '--merge-output-format', 'mkv',
        '-o', path.join(WORK_DIR, '%(title).120s.%(ext)s'),
        url
    ]);
    const files = fs.readdirSync(WORK_DIR).filter(f => !f.endsWith('.png') && !f.endsWith('.xml') && !f.endsWith('.srt'));
    if (files.length === 0) throw new Error('Download failed: no output file produced');
    return path.join(WORK_DIR, files[0]);
}

async function loadWorldTldSet() {
    const fallback = [
        'com','net','org','info','biz','xyz','top','site','online','club','vip','live','pro',
        'store','shop','app','dev','io','me','tv','cc','co','bd','in','pk','uk','us','ca','au',
        'de','fr','nl','ru','jp','kr','cn','br','mx','es','it','pl','se','ch','be','at','dk',
        'rs','to','gg','ly','is','sh','ai','ws','fm','am','im','bz','vc','ag','lc','sc','sx',
        'fans','lol','boo','icu','cfd','sbs','cyou','lat','mom','skin','quest','rest','bar','ink',
        'mov','watch','stream','download','video','film','movie','guru','world','asia','mobi','name',
        'tel','eu','one','fun','space','tech','cloud','host','press','link','click','today','life'
    ];
    const tlds = new Set(fallback.map(t => t.toUpperCase()));
    try {
        const res = await axios.get('https://data.iana.org/TLD/tlds-alpha-by-domain.txt', { timeout: 10000 });
        for (const line of String(res.data || '').split(/\r?\n/)) {
            const trimmed = line.trim().toUpperCase();
            if (trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('XN--')) {
                tlds.add(trimmed);
            }
        }
        console.log('[TLD] Loaded world TLD list:', tlds.size);
    } catch (e) {
        console.warn('[TLD] Could not fetch IANA TLD list, using fallback:', e.message);
    }
    return tlds;
}

function scanSubtitleTextForDomains(text, extraDomains = [], worldTlds = null) {
    // Strip SRT timestamps, HTML/ASS tags WITHOUT inserting spaces (so rainbow <font>V<font>e<font>g<font>a reconstructs!)
    const cleaned = String(text || '')
        .replace(/\u200B|\u200C|\u200D|\uFEFF/g, '')
        .replace(/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/g, ' ')
        .replace(/<[^>]+>/g, '')
        .replace(/\{\\[^}]+\}/g, '');
    const collapsed = cleaned.replace(/\s+/g, '');

    const directPatterns = [
        /https?:\/\/[^\s<>"]+/i,
        /\bwww\.[a-z0-9-]+(?:\.[a-z0-9-]+)+/i,
        /\bt\.me\/[a-z0-9_]+/i,
        /@[a-z0-9_]{4,}/i,
        /\b(?:vegamovies|vegamoviez|rogmovies|hdhub4u|katmoviehd|mlwbd|1?tamilmv|filmyzilla|filmy4wap|bolly4u|moviesmod|uhdmovies|olamovies|mkvcinemas|desiremovies|9xmovies|ssrmovies|pagalmovies|downloadhub|cineb|cinevood|movies4u|hubcloud|hubdrive|nexdrive|hblinks)\b/i
    ];
    for (const d of extraDomains) {
        if (d && typeof d === 'string' && d.trim()) {
            const escaped = d.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            directPatterns.push(new RegExp(escaped, 'i'));
        }
    }
    for (const rx of directPatterns) {
        const m = cleaned.match(rx) || collapsed.match(rx);
        if (m) return m[0];
    }

    // Match any domain with any valid world TLD (from IANA list)
    const abbrLeft = new Set(['mr', 'mrs', 'ms', 'dr', 'st', 'vs', 'jr', 'sr', 'prof', 'rev', 'no', 'vol', 'ch', 'ep']);
    const domainRx = /\b([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9-]+)*\.([a-z]{2,24})\b/gi;
    let match;
    while ((match = domainRx.exec(cleaned)) !== null) {
        const full = match[0];
        const left = match[1];
        const tld = match[2];
        // Skip common English honorifics/abbreviations if followed by Capitalized word without space (e.g. Dr.House)
        if (abbrLeft.has(left.toLowerCase()) && /^[A-Z]/.test(tld)) continue;
        if (worldTlds && worldTlds.has(tld.toUpperCase())) {
            return full;
        }
    }
    return null;
}

function isBinarySubtitleBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length === 0) return false;
    // PGS (.sup) starts with "PG" + control/NUL bytes; binary formats (PGS/VobSub/DVB) contain NUL bytes
    if (buf.length >= 2 && buf[0] === 0x50 && buf[1] === 0x47 && buf.includes(0)) return true;
    if (buf.includes(0)) return true;
    const sampleLen = Math.min(buf.length, 512);
    let ctrl = 0;
    for (let i = 0; i < sampleLen; i++) {
        const b = buf[i];
        if (b < 32 && b !== 9 && b !== 10 && b !== 13) ctrl++;
    }
    return (ctrl / sampleLen) > 0.05;
}

function cleanSrtCues(srtText, extraDomains = [], worldTlds = null) {
    const raw = String(srtText || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
    const promoRx = /\b(?:download(?:ed)?\s+from|join\s+(?:our\s+)?(?:telegram|t\.me|channel|group|discord|whatsapp)|join\s+us\s+(?:on|at)\s+(?:telegram|t\.me|http|www|@)|official\s+telegram|visit\s+(?:our\s+)?(?:website|site|telegram|channel)|visit\s+us\s+(?:on|at)\s+(?:http|www)|subtitles?\s+by|synced\s+by|encoded\s+by|ripped\s+by|vegamov|rogmov|hdhub|moviesmod|katmovie)\b/i;

    // Handle raw .ass / .ssa subtitle format (Dialogue: lines have no blank lines between them)
    if (/^\[Script Info\]/im.test(raw) || /^Dialogue:/im.test(raw)) {
        const lines = raw.split('\n');
        const headerLines = lines.filter(l => !/^Dialogue:/i.test(l));
        const dialogueLines = lines.filter(l => /^Dialogue:/i.test(l));
        const kept = [];
        const removedSamples = [];
        for (const dl of dialogueLines) {
            const domainHit = scanSubtitleTextForDomains(dl, extraDomains, worldTlds);
            const promoHit = promoRx.test(dl);
            if (domainHit || promoHit) {
                removedSamples.push(domainHit || 'promo-text');
            } else {
                kept.push(dl);
            }
        }
        return { total: dialogueLines.length, kept, removedSamples, isAss: true, headerLines };
    }

    const blocks = raw.split(/\n\s*\n+/);
    const tsRx = /\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/;
    const kept = [];
    const removedSamples = [];
    let total = 0;
    for (const blk of blocks) {
        const lines = blk.split('\n').map(l => l.trimEnd());
        const tsIdx = lines.findIndex(l => tsRx.test(l));
        if (tsIdx === -1) continue;
        total++;
        const domainHit = scanSubtitleTextForDomains(blk, extraDomains, worldTlds);
        const promoHit = promoRx.test(blk);
        if (domainHit || promoHit) {
            removedSamples.push(domainHit || 'promo-text');
        } else {
            const cueBody = lines.slice(tsIdx).join('\n').trim();
            if (cueBody) {
                kept.push(`${kept.length + 1}\n${cueBody}`);
            }
        }
    }
    return { total, kept, removedSamples, isAss: false };
}

function getSdhStats(track, subText = '') {
    const explicit = track?.properties?.flag_hearing_impaired === true ||
        /\b(?:sdh|hi|hearing[\s._-]*impaired)\b/i.test(String(track?.properties?.track_name || ''));
    if (!subText) return { explicit, sdhCount: 0, cueCount: 0 };
    const sdhMatches = String(subText).match(/♪|♫|\[(?:[a-z][a-z\s,'-]{2,28})\]|\((?:music|sighs?|groans?|chuckles?|laughs?|laughter|applause|coughs?|panting|screaming|whispering|thunder|knocking|ringing|footsteps|door\s+\w+)\)/gi) || [];
    const cueCount = (String(subText).match(/-->|^Dialogue:/gim) || []).length;
    return { explicit, sdhCount: sdhMatches.length, cueCount };
}

function detectIsSdh(track, subText = '') {
    const st = getSdhStats(track, subText);
    if (st.explicit) return true;
    return st.sdhCount >= 25 || (st.sdhCount >= 12 && st.cueCount > 0 && (st.sdhCount / st.cueCount) >= 0.08);
}

async function detectAudioLangWithWhisper(inputPath, audioIdx, durationSec, origHint = '') {
    const clipPath = path.join(WORK_DIR, `clip_${audioIdx}.wav`);
    const pyPath = path.join(WORK_DIR, 'detect_lang.py');
    const offsets = durationSec > 2600
        ? [900, 1500, 2400]
        : durationSec > 600
            ? [Math.floor(durationSec * 0.25), Math.floor(durationSec * 0.45), Math.floor(durationSec * 0.65)]
            : [Math.max(5, Math.floor(durationSec * 0.2)), Math.max(10, Math.floor(durationSec * 0.5))];
    try {
        const pyCode = [
            'import sys',
            'from faster_whisper import WhisperModel',
            'm = WhisperModel("base", device="cpu", compute_type="int8")',
            '_, info = m.transcribe(sys.argv[1], vad_filter=True)',
            'print(f"{info.language}:{info.language_probability:.3f}")'
        ].join('\n');
        fs.writeFileSync(pyPath, pyCode, 'utf8');
        const isExplicitUrdu = /\burdu\b/i.test(String(origHint || ''));
        const isoMap = { hi: 'hin', ur: (isExplicitUrdu ? 'urd' : 'hin'), en: 'eng', bn: 'ben', ta: 'tam', te: 'tel', ml: 'mal', kn: 'kan', pa: 'pan', mr: 'mar', gu: 'guj', ko: 'kor', ja: 'jpn', zh: 'chi', es: 'spa', fr: 'fre', ru: 'rus', ar: 'ara' };
        let bestLang = '';
        let bestProb = 0;
        for (const ss of offsets) {
            try { if (fs.existsSync(clipPath)) fs.unlinkSync(clipPath); } catch {}
            await runCmd('ffmpeg', ['-y', '-v', 'error', '-ss', String(ss), '-t', '25', '-i', inputPath, '-map', `0:a:${audioIdx}`, '-ac', '1', '-ar', '16000', '-f', 'wav', clipPath]);
            if (!fs.existsSync(clipPath) || fs.statSync(clipPath).size < 10000) continue;
            const { out } = await runCmd('python3', [pyPath, clipPath]);
            const [code, probStr] = String(out || '').trim().split(':');
            const prob = parseFloat(probStr || '0');
            console.log(`[WHISPER-BASE] Audio #${audioIdx} @${ss}s -> ${code} (prob=${prob})`);
            if (isoMap[code]) {
                if (prob >= 0.70) return isoMap[code];
                if (prob > bestProb) {
                    bestProb = prob;
                    bestLang = isoMap[code];
                }
            }
        }
        return bestProb >= 0.55 ? bestLang : '';
    } catch (e) {
        console.warn(`[WHISPER] Skipped #${audioIdx}:`, e.message);
        return '';
    } finally {
        try { if (fs.existsSync(clipPath)) fs.unlinkSync(clipPath); } catch {}
    }
}

function xmlEscape(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&apos;');
}

function fillVars(str, { fileName, siteName, resolution, year, language }) {
    if (!str) return '';
    return String(str)
        .replace(/\{fileName\}/g, fileName || '')
        .replace(/\{siteName\}/g, siteName || '')
        .replace(/\{resolution\}/g, resolution || '')
        .replace(/\{year\}/g, year || '')
        .replace(/\{language\}/g, language || '');
}

function deriveFolderName(fileName, cleanTitleYear = null) {
    if (cleanTitleYear && cleanTitleYear.title) {
        const seriesBase = cleanTitleYear.title.replace(/\s+S\d{1,2}E\d{1,3}.*$/i, '').trim();
        return cleanTitleYear.year ? `${seriesBase} (${cleanTitleYear.year})` : seriesBase;
    }
    let base = path.basename(fileName, path.extname(fileName));
    const parsed = parseTitleAndYear(base);
    if (parsed && parsed.title) {
        return parsed.year ? `${parsed.title} (${parsed.year})` : parsed.title;
    }
    const yearMatch = base.match(/^(.+?)[.\s_-]*\(?((?:19|20)\d{2})\)?/);
    if (yearMatch) {
        const title = yearMatch[1].replace(/\./g, ' ').replace(/[_-]+/g, ' ').trim();
        return `${title} (${yearMatch[2]})`;
    }
    return base.replace(/\./g, ' ').replace(/\s+/g, ' ').trim() || 'Remux Output';
}

function parseTitleAndYear(origBase) {
    let s = String(origBase || '')
        // Strip leading [site.com] or (site.com) (require at least one letter so (2026) is never stripped)
        .replace(/^\[[^\]]+\]\s*[-_–—.]*\s*/i, '')
        .replace(/^\([^)]*[a-z][^)]*\)\s*[-_–—.]*\s*/i, '')
        // Strip leading www.domain.tld followed by separator/space (never dot-joined title words!)
        .replace(/^www\.[a-z0-9-]+\.[a-z]{2,15}(?:\s*[-_–—]+\s*|\s+)/i, '')
        // Strip leading domain.tld ONLY when followed by explicit dash/underscore separator (e.g. "HDHub4u.Ms - ", "1TamilMV.zip - ")
        // Never strip dot-separated English title words like "How.to.Make" or "Lost.in.Space"!
        .replace(/^[a-z0-9-]+\.(?:com|net|org|in|cc|cv|lol|top|xyz|club|vip|pro|me|tv|zip|nl|boo|one|info|biz|site|online|live|io|ws|fm|to|gg|pk|bd|uk|us|ru|icu|cfd|sbs|ms|sh|bz|co|ai|st|sx|eu|foo|mom|dad|bar|ink|lat|pet|pics|art|best|uno|cyou|bond|quest|rest|fit|run|wiki|news|blog|zone|world|press|media|center|digital|network|systems|cloud|click|link|shop|store|fun|space|tech|mov|cam|tube|stream|watch)\s*[-_–—]+\s*/i, '')
        // Strip leading known site/group name with optional .tld (e.g. "Vegamovies - ", "Vegamoviez.Foo.", "Movies4u.Foo.", "HDHub4u.Ms_")
        .replace(/^(?:vegamovies|vegamoviez|movies4u|1?tamilmv|katmoviehd|mlwbd|movierulz|filmyzilla|filmy4wap|hdhub4u|bolly4u|9xmovies|ssrmovies|pagalmovies|desiremovies|mkvcinemas|downloadhub|olamovies|uhdmovies|moviesmod|topmovies|cineb|cinevood|rogmovies|extramovies|skymovieshd|worldfree4u|khatrimaza|jalshamoviez|yts|hubcloud|hubdrive|nexdrive|hblinks)(?:\.[a-z0-9]{2,15})?\s*(?:[-_–—.:]+|\s+)\s*/i, '')
        // Strip trailing @handle or -Group.tld
        .replace(/@[a-z0-9_]+/gi, ' ')
        .replace(/\s+/g, ' ');

    // Find release year (19xx or 20xx) — use the LAST match so titles like "1917 (2019)" or "Blade Runner 2049 (2017)" keep the year in the title
    const yearMatches = [...s.matchAll(/(?:^|[.\s_(-])((?:19|20)\d{2})(?=$|[.\s_)-])/g)];
    let yearMatch = yearMatches.length ? yearMatches[yearMatches.length - 1] : null;
    // If the only match is at the very start of the string (e.g. "1917.1080p") leaving an empty title, treat it as title, not year
    if (yearMatch && yearMatch.index === 0 && yearMatches.length === 1) {
        yearMatch = null;
    }
    const year = yearMatch ? yearMatch[1] : '';

    // Take everything before the year (or before first technical/resolution token if no year)
    let titlePart = s;
    if (yearMatch && yearMatch.index !== undefined) {
        titlePart = s.slice(0, yearMatch.index);
    } else {
        const techMatch = s.match(/[.\s_-](?:2160p|1080p|720p|480p|360p|WEB-?DL|BluRay|HDRip|WEBRip|x264|x265|HEVC|H\.?264|H\.?265|Dual[.\s_-]?Audio)/i);
        if (techMatch && techMatch.index !== undefined) {
            titlePart = s.slice(0, techMatch.index);
        }
    }

    // Preserve S01E01 if it was after year
    const epMatch = s.match(/\b(S\d{1,2}E\d{1,3})\b/i);
    let title = titlePart
        .replace(/\./g, ' ')
        .replace(/_/g, ' ')
        .replace(/[\[\]()]/g, ' ')
        .replace(/\s+-\s*$/g, '')
        .replace(/\s+/g, ' ')
        .trim();

    if (epMatch && !new RegExp(epMatch[1], 'i').test(title)) {
        title = `${title} ${epMatch[1].toUpperCase()}`.trim();
    }

    return { title: title || origBase.replace(/\./g, ' ').trim(), year };
}

function detectPlatformAndSource(origBase) {
    const platforms = [
        { rx: /\bAMZN\b/i, tag: 'AMZN' },
        { rx: /\b(?:NF|NETFLIX)\b/, tag: 'NF' },
        { rx: /\b(?:DSNP|HOTSTAR)\b/i, tag: 'DSNP' },
        { rx: /\bHS\b/, tag: 'DSNP' },
        { rx: /\bZEE5\b/i, tag: 'ZEE5' },
        { rx: /\b(?:SONY|SONYLIV)\b/i, tag: 'SonyLIV' },
        { rx: /\bJIOCINEMA\b/i, tag: 'JC' },
        { rx: /\bJC\b/, tag: 'JC' },
        { rx: /\b(?:ATVP|APPLETV)\b/i, tag: 'ATVP' },
        { rx: /\b(?:HBO|HMAX)\b/i, tag: 'MAX' },
        { rx: /\bMAX\b/, tag: 'MAX' },
        { rx: /\bHULU\b/i, tag: 'HULU' },
        { rx: /\bBONGO\b/i, tag: 'Bongo' },
        { rx: /\bCHORKI\b/i, tag: 'Chorki' },
        { rx: /\bHOICHOI\b/i, tag: 'Hoichoi' }
    ];
    const sources = [
        { rx: /\bWEB-?DL\b/i, tag: 'WEB-DL' },
        { rx: /\bWEB-?Rip\b/i, tag: 'WEBRip' },
        { rx: /\bBlu-?Ray\b/i, tag: 'BluRay' },
        { rx: /\bHDRip\b/i, tag: 'HDRip' },
        { rx: /\bDVDRip\b/i, tag: 'DVDRip' },
        { rx: /\bHDTC\b/i, tag: 'HDTC' },
        { rx: /\bCAMRip\b/i, tag: 'CAMRip' }
    ];
    const plat = platforms.find(p => p.rx.test(origBase))?.tag || '';
    const src = sources.find(s => s.rx.test(origBase))?.tag || (plat ? 'WEB-DL' : '');
    return [plat, src].filter(Boolean).join(' ');
}

function detectAudioCodecTag(audioTracks, origBase) {
    const a0 = audioTracks[0];
    const codecRaw = String(a0?.codec || a0?.properties?.codec_id || '').toUpperCase();
    const ch = Number(a0?.properties?.audio_channels || 0);
    const chSuffix = ch >= 8 ? '7.1' : ch >= 6 ? '5.1' : ch === 2 ? '2.0' : '';

    if (codecRaw.includes('E-AC-3') || codecRaw.includes('EAC3')) return `DDP${chSuffix || '5.1'}`;
    if (codecRaw.includes('AC-3') || codecRaw.includes('AC3')) return `DD${chSuffix || '5.1'}`;
    if (codecRaw.includes('TRUEHD')) return 'TrueHD';
    if (codecRaw.includes('DTS')) return 'DTS';
    if (codecRaw.includes('AAC')) return 'AAC';
    if (codecRaw.includes('OPUS')) return 'Opus';
    if (codecRaw.includes('FLAC')) return 'FLAC';

    const m = origBase.match(/\b(DDP5\.1|DDP2\.0|DD5\.1|DD2\.0|AAC|DTS|TrueHD|Atmos)\b/i);
    return m ? m[1] : '';
}

function detectVideoCodecTag(videoTracks, origBase) {
    const v0 = videoTracks[0];
    const codecRaw = String(v0?.codec || v0?.properties?.codec_id || '').toUpperCase();
    if (codecRaw.includes('HEVC') || codecRaw.includes('H.265') || codecRaw.includes('MPEGH')) return 'x265';
    if (codecRaw.includes('AVC') || codecRaw.includes('H.264')) return 'x264';
    if (codecRaw.includes('AV1')) return 'AV1';
    if (/\b(?:x265|HEVC|H\.?265)\b/i.test(origBase)) return 'x265';
    if (/\b(?:x264|H\.?264|AVC)\b/i.test(origBase)) return 'x264';
    return '';
}

function buildSmartFilename({ origBase, videoTracks, audioTracks, cleanSubCount, prefix, hintAudioPart = '', tmdbMeta = null, csvMeta = null, sourceMeta = null }) {
    const combinedHint = [origBase, sourceMeta?.downloadedFilename || '', sourceMeta?.advertised || '', csvMeta?.postTitle || ''].filter(Boolean).join(' ');
    let { title, year } = parseTitleAndYear(origBase);
    const isCdnOrHexHash = /^[0-9a-f]{16,}$/i.test(title.replace(/\s+/g, '')) || (/^[A-Za-z0-9_-]{18,}$/.test(String(origBase || '')) && !/[.\s]/.test(String(origBase || '')));
    if ((!title || isCdnOrHexHash || /^video$/i.test(title)) && (tmdbMeta?.title || csvMeta?.title)) {
        title = String(tmdbMeta?.title || csvMeta?.title).replace(/^Download(?=[A-Z0-9])/i, '').trim();
    }
    if (!year && (tmdbMeta?.year || tmdbMeta?.release_date || csvMeta?.year)) {
        year = String(tmdbMeta?.year || (tmdbMeta?.release_date ? String(tmdbMeta.release_date).slice(0, 4) : '') || csvMeta?.year || '').trim();
    }

    // Resolution from real video stream dimensions (with filename fallback)
    const dims = String(videoTracks[0]?.properties?.pixel_dimensions || '');
    const dimParts = dims.split('x');
    const w = parseInt(dimParts[0] || '0', 10);
    const h = parseInt(dimParts[1] || '0', 10);
    let resolution = '';
    if (w >= 3800 || h >= 2000) resolution = '2160p';
    else if (w >= 1800 || h >= 1000) resolution = '1080p';
    else if (w >= 1260 || h >= 700) resolution = '720p';
    else if (w > 0 || h > 0) resolution = '480p';
    else {
        const rm = origBase.match(/\b(2160p|1080p|720p|480p|360p)\b/i);
        if (rm) resolution = rm[1].toLowerCase();
    }

    // Audio languages from real audio tracks (code -> track_name -> origBase fallback)
    const knownLangs = ['Hindi', 'English', 'Bengali', 'Tamil', 'Telugu', 'Malayalam', 'Kannada', 'Punjabi', 'Marathi', 'Gujarati', 'Korean', 'Japanese', 'Chinese', 'Spanish', 'French', 'Russian', 'Arabic'];
    const langs = [];
    for (const a of audioTracks) {
        let name = langDisplayName(a.properties?.language);
        if (!name && a.properties?.track_name) {
            const tn = String(a.properties.track_name);
            name = knownLangs.find(l => new RegExp(`\\b${l}\\b`, 'i').test(tn)) || '';
        }
        if (name && !langs.includes(name)) langs.push(name);
    }
    if (langs.length === 0 || (audioTracks.length >= 2 && langs.length < 2)) {
        const abbrMap = [
            ['Hindi', /\b(?:hindi|hin)\b/i],
            ['English', /\b(?:english|eng)\b/i],
            ['Bengali', /\b(?:bengali|bangla|ben)\b/i],
            ['Tamil', /\b(?:tamil|tam)\b/i],
            ['Telugu', /\b(?:telugu|tel)\b/i],
            ['Malayalam', /\b(?:malayalam|mal)\b/i],
            ['Kannada', /\b(?:kannada|kan)\b/i],
            ['Punjabi', /\b(?:punjabi|pun)\b/i],
            ['Marathi', /\b(?:marathi|mar)\b/i],
            ['Gujarati', /\b(?:gujarati|guj)\b/i],
            ['Korean', /\b(?:korean|kor)\b/i],
            ['Japanese', /\b(?:japanese|jpn|jap)\b/i],
            ['Chinese', /\b(?:chinese|chi|zho)\b/i],
            ['Spanish', /\b(?:spanish|spa)\b/i],
            ['French', /\b(?:french|fre|fra)\b/i],
            ['Russian', /\b(?:russian|rus)\b/i],
            ['Arabic', /\b(?:arabic|ara)\b/i]
        ];
        for (const [langName, rx] of abbrMap) {
            if (rx.test(combinedHint) && !langs.includes(langName)) {
                langs.push(langName);
            }
        }
    }
    let audioPart = '';
    if (langs.length === 1) audioPart = langs[0];
    else if (langs.length === 2) audioPart = `Dual Audio [${langs.join(' + ')}]`;
    else if (langs.length >= 3) audioPart = `Multi Audio [${langs.join(' + ')}]`;
    else if (hintAudioPart) audioPart = hintAudioPart;
    else if (/dual[.\s_-]*audio/i.test(origBase)) audioPart = 'Dual Audio';

    const platformSource = detectPlatformAndSource(combinedHint);
    const audioCodec = detectAudioCodecTag(audioTracks, combinedHint);
    const videoCodec = detectVideoCodecTag(videoTracks, combinedHint);
    const subTag = cleanSubCount >= 2 ? 'MSub' : (cleanSubCount === 1 ? 'ESub' : '');

    const cleanTitleCapped = title.length > 80 ? title.slice(0, 80).replace(/\s+\S*$/, '').trim() : title;
    const core = [
        cleanTitleCapped,
        year ? `(${year})` : '',
        audioPart,
        resolution,
        platformSource,
        audioCodec,
        videoCodec,
        subTag
    ].filter(Boolean).join(' ');

    const finalBase = prefix ? `${prefix} - ${core}` : core;
    let safeName = finalBase.replace(/[\\/:*?"<>|]/g, '').replace(/\s+/g, ' ').trim();
    if (safeName.length > 170) safeName = safeName.slice(0, 170).replace(/\s+\S*$/, '').trim();
    return {
        outName: `${safeName}.mkv`,
        titleYear: { title, year },
        resolution,
        year,
        audioPart
    };
}

async function ensureGDriveFolder(drive, parentId, folderName) {
    const escaped = folderName.replace(/'/g, "\\'");
    const q = parentId
        ? `name='${escaped}' and '${parentId}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`
        : `name='${escaped}' and mimeType='application/vnd.google-apps.folder' and trashed=false`;
    const list = await drive.files.list({
        q,
        fields: 'files(id,name,webViewLink)',
        supportsAllDrives: true,
        includeItemsFromAllDrives: true
    });
    if (list.data.files && list.data.files.length > 0) {
        return list.data.files[0];
    }
    const created = await drive.files.create({
        requestBody: {
            name: folderName,
            mimeType: 'application/vnd.google-apps.folder',
            ...(parentId ? { parents: [parentId] } : {})
        },
        fields: 'id,name,webViewLink',
        supportsAllDrives: true
    });
    return created.data;
}

async function main() {
    const startedAt = Date.now();
    await report({ status: 'running', progress: 10, step: 'Fetching job configuration...' });

    let jobRes = null;
    for (let attempt = 0; attempt < 5; attempt++) {
        try {
            jobRes = await axios.get(
                `${CALLBACK_BASE}/api/github/worker/job/${JOB_ID}?token=${encodeURIComponent(JOB_TOKEN)}`,
                { timeout: 20000 }
            );
            break;
        } catch (err) {
            const st = err.response?.status || 0;
            if (attempt < 4 && (st === 404 || st >= 500 || !st)) {
                console.warn(`[JOB FETCH RETRY ${attempt + 1}/4] status=${st || err.code} — retrying in 2.5s...`);
                await new Promise(r => setTimeout(r, 2500));
                continue;
            }
            throw err;
        }
    }
    const job = jobRes.data;
    const isEncodeStage = String(job.stage || 'remux').startsWith('encode_');

    let posterPath = null;
    if (job.hasPoster) {
        posterPath = path.join(WORK_DIR, 'poster.png');
        const pRes = await axios.get(
            `${CALLBACK_BASE}/api/github/worker/poster/${JOB_ID}?token=${encodeURIComponent(JOB_TOKEN)}`,
            { responseType: 'arraybuffer', timeout: 30000 }
        );
        fs.writeFileSync(posterPath, Buffer.from(pRes.data));
    }

    const worldTlds = isEncodeStage ? null : await loadWorldTldSet();
    if (!job.gdrive?.connected) {
        throw new Error('Google Drive is not connected in Settings');
    }
    const auth = getGDriveAuth(job.gdrive);
    const drive = google.drive({ version: 'v3', auth });

    const cleanWorkDirForNext = () => {
        try {
            for (const entry of fs.readdirSync(WORK_DIR)) {
                if (entry === 'poster.png') continue;
                fs.rmSync(path.join(WORK_DIR, entry), { recursive: true, force: true });
            }
        } catch {}
    };

    const processMediaItem = async (itemUrl, itemCustomName, folderOverrideId, hintAudioPart, itemIdx, totalItems, itemSourceMeta = null) => {
        cleanWorkDirForNext();
        const itemStartedAt = Date.now();
        const prefixTag = totalItems > 1 ? `[${itemIdx + 1}/${totalItems}] ` : '';
        const scalePct = (localPct) => totalItems > 1
            ? Math.min(99, Math.round(((itemIdx + (localPct / 100)) / totalItems) * 90) + 10)
            : localPct;

        await report({ status: 'downloading', progress: scalePct(15), step: isEncodeStage ? `Downloading source for ${job.targetHeight}p encode...` : `${prefixTag}Downloading source media...` });
        const inputPath = await downloadInput(itemUrl, job.gdrive);
        console.log('[INPUT]', inputPath);

        await report({ status: 'scanning_subtitles', progress: scalePct(38), step: isEncodeStage ? 'Inspecting streams...' : `${prefixTag}Inspecting & scanning subtitles for domains...` });
        const { out: mkvJsonRaw } = await runCmd('mkvmerge', ['-J', inputPath]);
        const mkvInfo = JSON.parse(mkvJsonRaw);
        const tracks = Array.isArray(mkvInfo.tracks) ? mkvInfo.tracks : [];

    const videoTracks = tracks.filter(t => t.type === 'video');
    const audioTracks = tracks.filter(t => t.type === 'audio');
    const subTracks = tracks.filter(t => t.type === 'subtitles');

    // Detect real source resolution (handle Cinemascope e.g. 1920x800 = 1080p, 1280x534 = 720p)
    const dimsStr = String(videoTracks[0]?.properties?.pixel_dimensions || '');
    const dimParts = dimsStr.split('x');
    const sourceWidth = parseInt(dimParts[0] || '0', 10);
    const rawHeight = parseInt(dimParts[1] || '0', 10);
    let sourceHeight = rawHeight;
    if (sourceWidth >= 3800 || rawHeight >= 2000) sourceHeight = 2160;
    else if (sourceWidth >= 2500 || rawHeight >= 1400) sourceHeight = 1440;
    else if (sourceWidth >= 1800 || rawHeight >= 1000) sourceHeight = 1080;
    else if (sourceWidth >= 1260 || rawHeight >= 700) sourceHeight = 720;
    else if (sourceWidth > 0 || rawHeight > 0) sourceHeight = 480;

    const subtitleReport = { kept: [], avoided: [] };
    const cleanSubIds = [];
    const cleanedSrtAttachments = [];

    // 3-Step Audio 'und' Language Detection (tag -> track_name -> faster-whisper tiny 25s clip)
    const movDurationSec = Math.round(Number(mkvInfo?.container?.properties?.duration || 0) / 1e9) || 0;
    const trackNameLangMap = [
        [/\b(?:hindi|hin)\b/i, 'hin'],
        [/\b(?:english|eng)\b/i, 'eng'],
        [/\b(?:bengali|bangla|ben)\b/i, 'ben'],
        [/\b(?:tamil|tam)\b/i, 'tam'],
        [/\b(?:telugu|tel)\b/i, 'tel'],
        [/\b(?:malayalam|mal)\b/i, 'mal'],
        [/\b(?:kannada|kan)\b/i, 'kan'],
        [/\b(?:punjabi|pan)\b/i, 'pan'],
        [/\b(?:korean|kor)\b/i, 'kor'],
        [/\b(?:japanese|jpn)\b/i, 'jpn'],
    ];
    for (let aIdx = 0; aIdx < audioTracks.length; aIdx++) {
        const at = audioTracks[aIdx];
        const curLang = String(at.properties?.language || '').toLowerCase();
        const tName = String(at.properties?.track_name || '');
        if (!curLang || curLang === 'und') {
            const matchedFromName = trackNameLangMap.find(([rx]) => rx.test(tName));
            if (matchedFromName) {
                at.properties = at.properties || {};
                at.properties.language = matchedFromName[1];
                console.log(`[AUDIO] #${aIdx} inferred from track_name "${tName}" -> ${matchedFromName[1]}`);
            } else {
                const detected = await detectAudioLangWithWhisper(inputPath, aIdx, movDurationSec, path.basename(inputPath));
                if (detected) {
                    at.properties = at.properties || {};
                    at.properties.language = detected;
                }
            }
        }
    }

    const subSdhMap = new Map();
    const subStatsList = [];
    const oldAudioNameMap = new Map(audioTracks.map((a, i) => [i, String(a.properties?.track_name || '')]));
    const oldSubNameMap = new Map(subTracks.map((s) => [s.id, String(s.properties?.track_name || '')]));

    if (isEncodeStage) {
        // Subtitles in Stage 1 GDrive file are already domain-scanned & clean
        for (const sub of subTracks) {
            cleanSubIds.push(sub.id);
            subSdhMap.set(sub.id, detectIsSdh(sub, ''));
            subtitleReport.kept.push({ id: sub.id, language: sub.properties?.language || 'und' });
        }
    } else {
        for (let subIdx = 0; subIdx < subTracks.length; subIdx++) {
            const sub = subTracks[subIdx];
            const lang = sub.properties?.language || 'und';
            const trackName = String(sub.properties?.track_name || '');
            const subCodec = String(sub.codec || '');
            const subCodecId = String(sub.properties?.codec_id || '');
            const isBitmapSub = /PGS|VOBSUB|DVBSUB|BITMAP/i.test(`${subCodec} ${subCodecId}`);
            if (isBitmapSub) {
                // Bitmap/image subtitle (HDMV PGS, VobSub, DVB) — never feed raw binary to SRT parser; mkvmerge replaces track_name cleanly
                const isSdh = detectIsSdh(sub, '');
                cleanSubIds.push(sub.id);
                subSdhMap.set(sub.id, isSdh);
                subtitleReport.kept.push({ id: sub.id, language: lang, trackName, codec: subCodec, isSdh, note: 'bitmap/non-text kept safely' });
                console.log(`[SUB] Keeping bitmap track #${sub.id} (${lang}, ${subCodec || subCodecId || 'bitmap'}) safely`);
                continue;
            }
            const trackMatch = scanSubtitleTextForDomains(trackName, job.subtitleDomains || [], worldTlds);
            const tempSrt = path.join(WORK_DIR, `sub_${sub.id}.srt`);
            const tempRaw = path.join(WORK_DIR, `sub_${sub.id}.raw`);
            let text = '';
            let extractedBinary = false;
            try {
                await runCmd('ffmpeg', ['-y', '-v', 'error', '-i', inputPath, '-map', `0:s:${subIdx}`, '-c:s', 'srt', tempSrt]);
                if (fs.existsSync(tempSrt)) {
                    const rawBuf = fs.readFileSync(tempSrt);
                    if (isBinarySubtitleBuffer(rawBuf)) extractedBinary = true;
                    else text = rawBuf.toString('utf8');
                }
            } catch {
                try {
                    await runCmd('mkvextract', ['tracks', inputPath, `${sub.id}:${tempRaw}`]);
                    if (fs.existsSync(tempRaw)) {
                        const rawBuf = fs.readFileSync(tempRaw);
                        if (isBinarySubtitleBuffer(rawBuf)) extractedBinary = true;
                        else text = rawBuf.toString('utf8');
                    }
                } catch {}
            }
            if (text && !extractedBinary) {
                const sdhStats = getSdhStats(sub, text);
                const isSdh = detectIsSdh(sub, text);
                const { total, kept, removedSamples, isAss, headerLines } = cleanSrtCues(text, job.subtitleDomains || [], worldTlds);
                const promoRatio = removedSamples.length / Math.max(1, total);
                const isSpamTrack = removedSamples.length > 0 && (total <= 60 || kept.length < 80 || promoRatio > 0.25);
                const textPreview = String(text || '')
                    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFD]/g, '')
                    .replace(/\d{2}:\d{2}:\d{2}[,.]\d{3}\s*-->\s*\d{2}:\d{2}:\d{2}[,.]\d{3}/g, '')
                    .replace(/^\d+\s*$/gm, '')
                    .replace(/<[^>]+>|\{\\[^}]+\}/g, '')
                    .replace(/\s+/g, ' ')
                    .trim()
                    .slice(0, 350);
                if (total === 0 && removedSamples.length === 0) {
                    const rawHit = scanSubtitleTextForDomains(text, job.subtitleDomains || [], worldTlds);
                    if (rawHit) {
                        subtitleReport.avoided.push({ id: sub.id, language: lang, trackName, codec: subCodec, totalCues: 0, reason: 'Spam/Promo track (unparsed text)', matchedSample: rawHit, removedTextPreview: textPreview });
                        console.log(`[SUB] Avoiding spam unparsed track #${sub.id} (${lang}) — ${rawHit}`);
                    } else if (!textPreview) {
                        subtitleReport.avoided.push({ id: sub.id, language: lang, trackName, codec: subCodec, totalCues: 0, reason: 'Empty subtitle track (0 cues)', removedTextPreview: '' });
                        console.log(`[SUB] Skipping empty subtitle track #${sub.id} (${lang})`);
                    } else {
                        cleanSubIds.push(sub.id);
                        subSdhMap.set(sub.id, isSdh);
                        subtitleReport.kept.push({ id: sub.id, language: lang, trackName, codec: subCodec, isSdh, totalCues: 0, note: 'non-srt clean text kept safely' });
                        console.log(`[SUB] Keeping non-SRT clean track #${sub.id} (${lang}) safely`);
                    }
                } else if (isSpamTrack || kept.length === 0) {
                    subtitleReport.avoided.push({ id: sub.id, language: lang, trackName, codec: subCodec, totalCues: total, reason: `Spam/Promo track (${total} cues, ${kept.length} clean)`, matchedSample: removedSamples[0], removedTextPreview: textPreview });
                    console.log(`[SUB] Avoiding spam track #${sub.id} (${lang}, ${total} cues, ${kept.length} clean) — ${removedSamples[0]}`);
                } else if (removedSamples.length > 0) {
                    let cleanPath = path.join(WORK_DIR, isAss ? `sub_${sub.id}_clean.ass` : `sub_${sub.id}_clean.srt`);
                    const cleanBody = isAss ? [...(headerLines || []), ...kept].join('\n') + '\n' : kept.join('\n\n') + '\n';
                    fs.writeFileSync(cleanPath, cleanBody, 'utf8');
                    let cleanValid = true;
                    try {
                        await runCmd('mkvmerge', ['-J', cleanPath]);
                    } catch {
                        cleanValid = false;
                        if (!isAss) {
                            const fixedPath = path.join(WORK_DIR, `sub_${sub.id}_fixed.srt`);
                            try {
                                await runCmd('ffmpeg', ['-y', '-v', 'error', '-i', cleanPath, '-c:s', 'srt', fixedPath]);
                                await runCmd('mkvmerge', ['-J', fixedPath]);
                                cleanPath = fixedPath;
                                cleanValid = true;
                            } catch {}
                        }
                    }
                    if (!cleanValid) {
                        console.warn(`[SUB] Cleaned #${sub.id} rejected by mkvmerge, keeping original track safely`);
                        cleanSubIds.push(sub.id);
                        subSdhMap.set(sub.id, isSdh);
                        subStatsList.push({ id: sub.id, lang, stats: sdhStats, att: null });
                        subtitleReport.kept.push({ id: sub.id, language: lang, trackName, isSdh, totalCues: total, note: 'kept original (clean fallback)' });
                    } else {
                        const att = { origId: sub.id, path: cleanPath, language: lang === 'und' ? 'eng' : lang, trackName: '', oldTrackName: trackName, isSdh };
                        cleanedSrtAttachments.push(att);
                        subStatsList.push({ id: sub.id, lang: att.language, stats: sdhStats, att });
                        subtitleReport.kept.push({ id: sub.id, language: lang, trackName, isSdh, totalCues: total, keptCues: kept.length, note: `cleaned (${removedSamples.length} promo cues removed)` });
                        console.log(`[SUB] Cleaned #${sub.id} (${lang}${isSdh ? ' SDH' : ''}) — removed ${removedSamples.length} promo cues, kept ${kept.length}`);
                    }
                } else {
                    // Subtitle text itself has NO domains/promo — ALWAYS keep it (even if trackName had VegaMovies; mkvmerge replaces track_name with MovieHubBD.Com)
                    cleanSubIds.push(sub.id);
                    subSdhMap.set(sub.id, isSdh);
                    subStatsList.push({ id: sub.id, lang, stats: sdhStats, att: null });
                    subtitleReport.kept.push({ id: sub.id, language: lang, trackName, isSdh, totalCues: total });
                    console.log(`[SUB] Keeping #${sub.id} (${lang}${isSdh ? ' SDH' : ''}) — clean text (${total} cues)`);
                }
            } else {
                // Could not extract text (e.g. PGS/VobSub image sub) — NEVER drop just because of trackName! Keep safely.
                const isSdh = detectIsSdh(sub, '');
                cleanSubIds.push(sub.id);
                subSdhMap.set(sub.id, isSdh);
                subtitleReport.kept.push({ id: sub.id, language: lang, trackName, isSdh, note: 'non-text/kept safely' });
            }
        }
        // Relative SDH disambiguation when 2+ subtitles share the same language (e.g. Normal vs SDH)
        const byLang = new Map();
        for (const item of subStatsList) {
            const arr = byLang.get(item.lang) || [];
            arr.push(item);
            byLang.set(item.lang, arr);
        }
        for (const [, group] of byLang.entries()) {
            if (group.length < 2) continue;
            if (group.some(g => g.stats.explicit)) continue;
            const counts = group.map(g => g.stats.sdhCount);
            const minCount = Math.min(...counts);
            const maxCount = Math.max(...counts);
            if (maxCount >= 20 && maxCount >= Math.max(minCount * 1.5, minCount + 12)) {
                for (const g of group) {
                    const isTrueSdh = g.stats.sdhCount >= Math.max(minCount * 1.5, minCount + 12) && g.stats.sdhCount >= 20;
                    if (g.att) g.att.isSdh = isTrueSdh;
                    else subSdhMap.set(g.id, isTrueSdh);
                }
            }
        }
    }

    // If encode stage, transcode video to targetHeight while copying audio & clean subtitles
    let muxInputPath = inputPath;
    let effectiveVideoTracks = videoTracks;
    let effectiveAudioTracks = audioTracks;
    let effectiveSubIds = cleanSubIds;
    let effectiveSubTracks = subTracks;

    if (isEncodeStage && job.targetHeight) {
        const ep = job.encodingPresets || {};
        const vCodec = ep.videoCodec === 'libx265' ? 'libx265' : 'libx264';
        const preset = ep.preset || 'fast';
        const th = Number(job.targetHeight);
        const crf = th >= 1080 ? (ep.crf1080 ?? 20) : th >= 720 ? (ep.crf720 ?? 22) : (ep.crf480 ?? 24);
        const durationNs = Number(mkvInfo?.container?.properties?.duration || 0);
        const durationSecTotal = durationNs > 0 ? durationNs / 1e9 : 0;

        const encodedTemp = path.join(WORK_DIR, `encoded_${th}p.mkv`);
        await report({ status: 'encoding', progress: 42, step: `Encoding ${th}p (${vCodec}, audio copy)...` });

        const ffArgs = [
            '-y', '-i', inputPath,
            '-map', '0:v:0', '-map', '0:a?', '-map', '0:s?',
            '-vf', `scale=-2:${th}`,
            '-c:v', vCodec,
            '-preset', String(preset),
            '-crf', String(crf),
            '-pix_fmt', 'yuv420p',
            '-c:a', 'copy',
            '-c:s', 'copy',
            '-progress', 'pipe:1',
            encodedTemp
        ];

        let lastFfReport = 0;
        await runCmd('ffmpeg', ffArgs, (chunk) => {
            if (durationSecTotal > 0) {
                const m = chunk.match(/out_time_ms=(\d+)/);
                if (m) {
                    const curSec = parseInt(m[1], 10) / 1e6;
                    const encPct = Math.min(100, Math.max(0, Math.round((curSec / durationSecTotal) * 100)));
                    const now = Date.now();
                    if (now - lastFfReport > 3000) {
                        lastFfReport = now;
                        const pct = Math.min(74, 42 + Math.round((encPct / 100) * 32));
                        report({ status: 'encoding', progress: pct, step: `Encoding ${th}p (${encPct}%)...` });
                    }
                }
            }
        });

        muxInputPath = encodedTemp;
        const { out: encJsonRaw } = await runCmd('mkvmerge', ['-J', muxInputPath]);
        const encInfo = JSON.parse(encJsonRaw);
        const encTracks = Array.isArray(encInfo.tracks) ? encInfo.tracks : [];
        effectiveVideoTracks = encTracks.filter(t => t.type === 'video');
        effectiveAudioTracks = encTracks.filter(t => t.type === 'audio').map((t, idx) => {
            const origLang = audioTracks[idx]?.properties?.language;
            if (origLang && origLang !== 'und') {
                t.properties = t.properties || {};
                t.properties.language = origLang;
            }
            return t;
        });
        effectiveSubTracks = encTracks.filter(t => t.type === 'subtitles');
        effectiveSubIds = effectiveSubTracks.map(t => t.id);
    }

    await report({ status: 'remuxing', progress: scalePct(isEncodeStage ? 75 : 60), step: `${prefixTag}Cleaning metadata & remuxing MKV (0%)...`, subtitleReport });

    const origBase = path.basename(inputPath, path.extname(inputPath));
    const smart = buildSmartFilename({
        origBase,
        videoTracks: effectiveVideoTracks,
        audioTracks: effectiveAudioTracks,
        cleanSubCount: effectiveSubIds.length + cleanedSrtAttachments.length,
        prefix: job.filenamePrefix || '',
        hintAudioPart: hintAudioPart || job.hintAudioPart || '',
        tmdbMeta: job.tmdb || null,
        csvMeta: job.csvMeta || null,
        sourceMeta: itemSourceMeta || null
    });
    const outName = itemCustomName
        ? (itemCustomName.endsWith('.mkv') ? itemCustomName : `${itemCustomName}.mkv`)
        : smart.outName;
    const outDir = path.join(WORK_DIR, 'out');
    fs.mkdirSync(outDir, { recursive: true });
    const outputPath = path.join(outDir, outName);

    const metaTpl = job.metadataTemplate || {};
    const codecTpl = job.codecTemplate || {};
    const siteName = metaTpl.siteName || '';
    const cleanTrackSite = String(siteName || '').replace(/^Downloaded\s+From\s*[-–—:]\s*/i, '').trim() || 'MovieHubBD.Com';
    const baseNoExt = path.basename(outName, '.mkv');
    const year = smart.year || '';
    const resolution = smart.resolution || '';

    const globalTitle = fillVars(metaTpl.globalTitle || '{fileName} | {siteName}', { fileName: baseNoExt, siteName, resolution, year });

    const args = [
        '-o', outputPath,
        '--no-attachments',
        '--no-global-tags',
        '--title', globalTitle
    ];

    if (effectiveVideoTracks.length > 0) {
        args.push('--video-tracks', effectiveVideoTracks.map(t => t.id).join(','));
        for (const t of effectiveVideoTracks) {
            const lang = langDisplayName(t.properties?.language);
            const cname = codecTpl.videoCodecName || fillVars(metaTpl.trackNames?.video || '{language} | {siteName}', { fileName: baseNoExt, siteName: cleanTrackSite, resolution, year, language: lang });
            const finalName = codecTpl.videoCodecName ? (lang ? `${lang} | ${cname}` : cname) : cname;
            if (finalName) args.push('--track-name', `${t.id}:${finalName}`);
        }
    }

    if (effectiveAudioTracks.length > 0) {
        args.push('--audio-tracks', effectiveAudioTracks.map(t => t.id).join(','));
        const hindiTrack = effectiveAudioTracks.find(t => {
            const iso = String(t.properties?.language || '').toLowerCase();
            const tn = String(t.properties?.track_name || '');
            return iso === 'hin' || iso === 'hi' || /\b(?:hindi|hin)\b/i.test(tn);
        });
        for (const t of effectiveAudioTracks) {
            const iso = t.properties?.language;
            if (iso && iso !== 'und') args.push('--language', `${t.id}:${iso}`);
            if (hindiTrack) {
                const isHin = t.id === hindiTrack.id;
                args.push('--default-track', `${t.id}:${isHin ? 'yes' : 'no'}`, '--forced-track', `${t.id}:${isHin ? 'yes' : 'no'}`);
            }
            const lang = langDisplayName(iso);
            const cname = codecTpl.audioCodecName || fillVars(metaTpl.trackNames?.audio || '{language} | {siteName}', { fileName: baseNoExt, siteName: cleanTrackSite, resolution, year, language: lang });
            const finalName = codecTpl.audioCodecName ? (lang ? `${lang} | ${cname}` : cname) : cname;
            if (finalName) args.push('--track-name', `${t.id}:${finalName}`);
        }
    }

    if (effectiveSubIds.length > 0) {
        args.push('--subtitle-tracks', effectiveSubIds.join(','));
        for (const t of effectiveSubTracks.filter(s => effectiveSubIds.includes(s.id))) {
            const lang = langDisplayName(t.properties?.language);
            const isSdh = subSdhMap.get(t.id) === true;
            const subLangLabel = isSdh && lang ? `${lang} (SDH)` : (isSdh ? 'SDH' : lang);
            const subTplSite = String(codecTpl.subCodecName || cleanTrackSite).replace(/^Downloaded\s+From\s*[-–—:]\s*/i, '').trim() || 'MovieHubBD.Com';
            const finalName = subLangLabel ? `${subLangLabel} | ${subTplSite}` : subTplSite;
            if (finalName) args.push('--track-name', `${t.id}:${finalName}`);
            args.push('--default-track', `${t.id}:no`, '--forced-track', `${t.id}:no`);
        }
    } else {
        args.push('--no-subtitles');
    }

    // Build Matroska Global Tags XML (Description, Title, Encoded By, etc.)
    const containerFields = Array.isArray(metaTpl.containerMetadata) ? metaTpl.containerMetadata : [];
    const globalTagGroups = Array.isArray(metaTpl.globalTags) ? metaTpl.globalTags : [];
    if (containerFields.length > 0 || globalTagGroups.length > 0) {
        let xml = '<?xml version="1.0" encoding="UTF-8"?>\n<Tags>\n';
        if (containerFields.length > 0) {
            xml += '  <Tag>\n    <Targets />\n';
            for (const f of containerFields) {
                if (!f.key) continue;
                const val = fillVars(f.value || '', { fileName: baseNoExt, siteName, resolution, year });
                xml += `    <Simple><Name>${xmlEscape(f.key)}</Name><String>${xmlEscape(val)}</String></Simple>\n`;
            }
            xml += '  </Tag>\n';
        }
        for (const grp of globalTagGroups) {
            xml += '  <Tag>\n    <Targets />\n';
            for (const s of (grp.simple || [])) {
                if (!s.name) continue;
                const val = fillVars(s.string || '', { fileName: baseNoExt, siteName, resolution, year });
                xml += `    <Simple><Name>${xmlEscape(s.name)}</Name><String>${xmlEscape(val)}</String></Simple>\n`;
            }
            xml += '  </Tag>\n';
        }
        xml += '</Tags>\n';
        const tagsPath = path.join(WORK_DIR, 'tags.xml');
        fs.writeFileSync(tagsPath, xml, 'utf8');
        args.push('--global-tags', tagsPath);
    }

    if (posterPath && fs.existsSync(posterPath)) {
        args.push('--attachment-name', 'cover.png', '--attachment-mime-type', 'image/png', '--attach-file', posterPath);
    }

    args.push(muxInputPath);

    for (const cs of cleanedSrtAttachments) {
        const cLang = langDisplayName(cs.language) || 'English';
        const subLangLabel = cs.isSdh ? `${cLang} (SDH)` : cLang;
        const subTplSite = String(codecTpl.subCodecName || cleanTrackSite).replace(/^Downloaded\s+From\s*[-–—:]\s*/i, '').trim() || 'MovieHubBD.Com';
        const cTrackName = `${subLangLabel} | ${subTplSite}`;
        args.push('--language', `0:${cs.language || 'eng'}`, '--default-track', '0:no', '--forced-track', '0:no');
        if (cTrackName) args.push('--track-name', `0:${cTrackName}`);
        args.push(cs.path);
    }

    // Generate & attach styled .ass branding subtitle track (0.1s soft-mux, zero re-encode)
    const totalCleanSubs = effectiveSubIds.length + cleanedSrtAttachments.length;
    const brandCfg = job.brandSubtitle || {};
    if (brandCfg.enabled !== false) {
        try {
            let movDur = 0;
            try {
                const { out: durRaw } = await runCmd('ffprobe', [
                    '-v', 'quiet', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', muxInputPath
                ]);
                movDur = Math.round(parseFloat(String(durRaw || '').trim()) || 0);
            } catch {}
            if (!movDur || movDur < 60) movDur = 7200;

            const fmtAss = (sec) => {
                const s = Math.max(0, Math.floor(sec));
                const h = Math.floor(s / 3600);
                const m = Math.floor((s % 3600) / 60);
                const ss = s % 60;
                return `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}.00`;
            };
            const styleHighlight = (txt) => String(txt || '')
                .replace(/\r?\n/g, ' ')
                .replace(/(MovieHubBD\.Com)/gi, '{\\c&H0000D7FF&\\b1}$1{\\b0\\c&H00FFFFFF&}');

            const rawMsgs = String(brandCfg.messages || '')
                .split(/\r?\n/)
                .map(x => x.trim())
                .filter(Boolean);
            const msgs = rawMsgs.length > 0 ? rawMsgs : [
                'Downloaded From MovieHubBD.Com',
                'নকল সাইট এড়িয়ে চলুন! সবসময় আসল সাইট MovieHubBD.Com থেকে ডাউনলোড করুন',
                'আমাদের রানিং সাইট ভিজিট করুন: MovieHubBD.Com — সবার আগে নতুন মুভি ও সিরিজ'
            ];

            const intervalSec = Math.max(60, (Number(brandCfg.intervalMin) || 12) * 60);
            const showDur = Math.max(3, Math.min(30, Number(brandCfg.durationSec) || 10));
            const alignment = brandCfg.position === 'bottom' ? 2 : 8;

            const assLines = [
                '[Script Info]',
                'ScriptType: v4.00+',
                'PlayResX: 1920',
                'PlayResY: 1080',
                'ScaledBorderAndShadow: yes',
                '',
                '[V4+ Styles]',
                'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
                `Style: Brand,Sans,44,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,2.5,1.2,${alignment},40,40,28,1`,
                '',
                '[Events]',
                'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
            ];

            // Intro cue
            assLines.push(`Dialogue: 0,${fmtAss(8)},${fmtAss(8 + showDur)},Brand,,0,0,0,,${styleHighlight(msgs[0])}`);

            // Periodic cues across full movie duration
            let msgIdx = 1;
            for (let t = intervalSec; t < movDur - 35; t += intervalSec) {
                const lineText = msgs[msgIdx % msgs.length];
                assLines.push(`Dialogue: 0,${fmtAss(t)},${fmtAss(t + showDur)},Brand,,0,0,0,,${styleHighlight(lineText)}`);
                msgIdx++;
            }

            // Outro cue near end of movie
            if (movDur > 90) {
                const outroStart = Math.max(30, movDur - 22);
                assLines.push(`Dialogue: 0,${fmtAss(outroStart)},${fmtAss(outroStart + showDur)},Brand,,0,0,0,,${styleHighlight('Thanks for watching! Always visit MovieHubBD.Com')}`);
            }

            const brandAssPath = path.join(WORK_DIR, 'brand_sub.ass');
            fs.writeFileSync(brandAssPath, assLines.join('\n') + '\n', 'utf8');
            const trackTitle = `${cleanTrackSite} [Info]`;
            args.push('--language', '0:ben', '--track-name', `0:${trackTitle}`, '--default-track', '0:yes', '--forced-track', '0:yes', brandAssPath);
        } catch (brandErr) {
            console.warn('[BRAND-SUB] Skipped:', brandErr.message);
        }
    }
    let lastMkvReport = 0;
    try {
        await runCmd('mkvmerge', args, (chunk) => {
            const m = chunk.match(/Progress:\s*(\d+)%/i);
            if (m) {
                const mkvPct = parseInt(m[1], 10);
                const now = Date.now();
                if (now - lastMkvReport > 1500) {
                    lastMkvReport = now;
                    const pct = scalePct(60 + Math.round((mkvPct / 100) * 20));
                    report({ status: 'remuxing', progress: pct, step: `${prefixTag}Remuxing MKV (${mkvPct}%)...` });
                }
            }
        });
    } catch (mkvErr) {
        const isWarnOnly = /exited with code 1\b/i.test(String(mkvErr.message || '')) &&
            fs.existsSync(outputPath) &&
            fs.statSync(outputPath).size >= 5 * 1024 * 1024;
        if (!isWarnOnly) throw mkvErr;
        console.warn('[MKVMERGE WARN] Completed with exit code 1 warnings, verifying output file...');
    }

    const outputSize = fs.statSync(outputPath).size;
    if (outputSize < 5 * 1024 * 1024) {
        throw new Error(`Post-remux integrity check failed: output file too small (${outputSize} bytes)`);
    }
    let trackAudit = {
        input: {
            video: videoTracks.length,
            audio: audioTracks.length,
            audioLangs: audioTracks.map(a => a.properties?.language || 'und'),
            subs: subTracks.length,
            subDetails: subTracks.map(s => ({ id: s.id, language: s.properties?.language || 'und', trackName: s.properties?.track_name || '', codec: s.codec || '' }))
        },
        output: null,
        keptSubs: subtitleReport.kept,
        removedSubs: subtitleReport.avoided
    };
    try {
        const { out: outJsonRaw } = await runCmd('mkvmerge', ['-J', outputPath]);
        const outInfo = JSON.parse(outJsonRaw);
        const outTracks = Array.isArray(outInfo.tracks) ? outInfo.tracks : [];
        if (!outTracks.some(t => t.type === 'video')) {
            throw new Error('Post-remux integrity check failed: missing video track');
        }
        if (effectiveAudioTracks.length > 0 && !outTracks.some(t => t.type === 'audio')) {
            throw new Error('Post-remux integrity check failed: missing audio track');
        }
        const outDurSec = Math.round(Number(outInfo?.container?.properties?.duration || 0) / 1e9) || 0;
        if (movDurationSec > 60 && outDurSec > 0 && Math.abs(outDurSec - movDurationSec) > 15) {
            throw new Error(`Post-remux integrity check failed: duration mismatch (in=${movDurationSec}s, out=${outDurSec}s)`);
        }
        const outVid = outTracks.filter(t => t.type === 'video');
        const outAud = outTracks.filter(t => t.type === 'audio');
        const outSub = outTracks.filter(t => t.type === 'subtitles');
        trackAudit.output = {
            video: outVid.length,
            audio: outAud.length,
            audioLangs: outAud.map(a => a.properties?.language || 'und'),
            audioDetails: outAud.map((a, idx) => ({
                id: a.id,
                language: a.properties?.language || 'und',
                oldName: oldAudioNameMap.get(idx) || '',
                newName: a.properties?.track_name || '',
                isDefault: Boolean(a.properties?.default_track),
                isForced: Boolean(a.properties?.forced_track)
            })),
            subs: outSub.length,
            subDetails: outSub.map((s, sOutIdx) => {
                const origSub = effectiveSubIds[sOutIdx] !== undefined ? oldSubNameMap.get(effectiveSubIds[sOutIdx]) : (cleanedSrtAttachments[sOutIdx - effectiveSubIds.length]?.oldTrackName || '');
                const tn = String(s.properties?.track_name || '');
                return {
                    id: s.id,
                    language: s.properties?.language || 'und',
                    oldName: origSub || '',
                    newName: tn,
                    trackName: tn,
                    codec: s.codec || '',
                    isSdh: /\bSDH\b/i.test(tn),
                    isDefault: Boolean(s.properties?.default_track),
                    isForced: Boolean(s.properties?.forced_track)
                };
            })
        };
        console.log(`[INTEGRITY OK] ${outName} -> ${(outputSize / 1048576).toFixed(1)} MB, ${outDurSec}s, tracks=${outTracks.length}`);
    } catch (intErr) {
        if (String(intErr.message || '').includes('Post-remux integrity check failed')) throw intErr;
        console.warn('[INTEGRITY WARN] mkvmerge -J check warning:', intErr.message);
    }
    await report({ status: 'uploading', progress: scalePct(80), step: `${prefixTag}Creating GDrive folder & uploading (0%)...` });

    let folder = null;
    const targetExistingFolder = folderOverrideId || job.existingFolderId;
    if (targetExistingFolder) {
        try {
            const fRes = await drive.files.get({ fileId: targetExistingFolder, fields: 'id,name,webViewLink', supportsAllDrives: true });
            folder = fRes.data;
        } catch (e) {
            console.warn('[GDRIVE] existingFolderId not accessible, creating own folder:', e.message);
        }
    }
    if (!folder) {
        const parentId = job.customFolderId || job.githubParentFolderId || job.gdriveRouting?.remux || job.gdrive?.rootFolderId || null;
        const folderName = deriveFolderName(outName, itemCustomName ? null : smart.titleYear);
        folder = await ensureGDriveFolder(drive, parentId, folderName);
    }

    let uploadedBytes = 0, lastUpReport = 0;
    const uploadStream = fs.createReadStream(outputPath);
    uploadStream.on('data', chunk => {
        uploadedBytes += chunk.length;
        const now = Date.now();
        if (now - lastUpReport > 2000 && outputSize > 0) {
            lastUpReport = now;
            const upPct = Math.min(100, Math.round((uploadedBytes / outputSize) * 100));
            const pct = scalePct(Math.min(99, 80 + Math.round((upPct / 100) * 19)));
            report({ status: 'uploading', progress: pct, step: `${prefixTag}Uploading to GDrive (${upPct}%)...` });
        }
    });

    const uploaded = await drive.files.create({
        requestBody: {
            name: outName,
            parents: [folder.id]
        },
        media: {
            mimeType: 'video/x-matroska',
            body: uploadStream
        },
        fields: 'id,name,webViewLink,size',
        supportsAllDrives: true
    });

    const uploadedSize = Number(uploaded?.data?.size || 0);
    if (outputSize > 0 && uploadedSize > 0 && uploadedSize !== outputSize) {
        throw new Error(`GDrive upload size mismatch: expected ${outputSize} bytes, got ${uploadedSize} bytes`);
    }

    // Make folder & file viewable by link
    try {
        await drive.permissions.create({ fileId: folder.id, requestBody: { role: 'reader', type: 'anyone' }, supportsAllDrives: true });
        await drive.permissions.create({ fileId: uploaded.data.id, requestBody: { role: 'reader', type: 'anyone' }, supportsAllDrives: true });
    } catch {}

    const itemDurationSec = Math.round((Date.now() - itemStartedAt) / 1000);
    return {
        outputFileName: outName,
        sourceFileName: path.basename(inputPath),
        sourceMeta: { ...(itemSourceMeta || {}), finalUrl: (itemSourceMeta && itemSourceMeta.finalUrl) || itemUrl || null },
        outputSize,
        sourceHeight,
        trackAudit,
        gdriveFolderId: folder.id,
        gdriveFolderName: folder.name,
        gdriveFolderUrl: folder.webViewLink || `https://drive.google.com/drive/folders/${folder.id}`,
        gdriveFileId: uploaded.data.id,
        gdriveFileUrl: uploaded.data.webViewLink || `https://drive.google.com/file/d/${uploaded.data.id}/view`,
        subtitleReport,
        durationSec: itemDurationSec,
        audioPart: smart.audioPart || ''
    };
    }; // end processMediaItem

    if (Array.isArray(job.multiLinks) && job.multiLinks.length > 0) {
        let sharedFolderId = job.existingFolderId || '';
        let sharedAudioPart = job.hintAudioPart || '';
        let completedCount = 0;
        let pendingFinal = null;
        for (let i = 0; i < job.multiLinks.length; i++) {
            const ml = job.multiLinks[i];
            if (!ml || !ml.url) continue;
            let itemRes = null;
            for (let attempt = 1; attempt <= 2; attempt++) {
                try {
                    itemRes = await processMediaItem(ml.url, ml.customFileName || '', sharedFolderId, sharedAudioPart, i, job.multiLinks.length, ml.sourceMeta || null);
                    break;
                } catch (itemErr) {
                    console.error(`[MULTI] Link #${i + 1} attempt ${attempt} failed:`, itemErr.message);
                    if (attempt < 2) await new Promise(r => setTimeout(r, 3000));
                }
            }
            if (itemRes) {
                sharedFolderId = itemRes.gdriveFolderId || sharedFolderId;
                if (!sharedAudioPart && itemRes.audioPart) sharedAudioPart = itemRes.audioPart;
                completedCount++;
                if (pendingFinal) {
                    await report({ extraFileCompleted: pendingFinal });
                }
                pendingFinal = itemRes;
            }
        }
        if (!pendingFinal) throw new Error('All links in this folder failed');
        const totalDurationSec = Math.round((Date.now() - startedAt) / 1000);
        await report({
            status: 'completed',
            progress: 100,
            step: `Completed (${completedCount}/${job.multiLinks.length} files)`,
            ...pendingFinal,
            durationSec: totalDurationSec
        });
        console.log('✅ Multi-link folder completed in', totalDurationSec, 's');
    } else {
        const res = await processMediaItem(job.url, job.customFileName, job.existingFolderId, job.hintAudioPart || '', 0, 1, job.sourceMeta || null);
        const durationSec = Math.round((Date.now() - startedAt) / 1000);
        await report({
            status: 'completed',
            progress: 100,
            step: 'Completed',
            ...res,
            durationSec
        });
        console.log('✅ Job completed in', durationSec, 's');
    }
}

main().catch(async (err) => {
    console.error('❌ Worker failed:', err);
    await report({ status: 'failed', step: 'Failed', error: err.message || 'Worker error' });
    process.exit(1);
});
