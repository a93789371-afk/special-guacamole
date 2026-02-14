require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');
const url = require('url');

const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');
const BEARER_TOKEN = process.env.X_BEARER_TOKEN;

// In-memory cache for speed
let cachedTweets = [];
try {
    if (fs.existsSync(DATA_FILE)) {
        cachedTweets = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8') || '[]');
    }
} catch (e) {
    cachedTweets = [];
}

// Monitoring state
let currentTarget = 'Claudiashein'; // Default to Claudia as requested
let currentInterval = null;
let currentUserId = null;
let currentUserData = { name: 'Cargando...', username: '...' };

const MIME_TYPES = {
    '.html': 'text/html',
    '.js': 'text/javascript',
    '.css': 'text/css',
    '.json': 'application/json',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
};

// --- Twitter Monitoring Logic ---
async function getUserId(username) {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 8000);
    try {
        const response = await fetch(`https://api.twitter.com/2/users/by/username/${username}`, {
            headers: { 'Authorization': `Bearer ${BEARER_TOKEN}` },
            signal: controller.signal
        });
        clearTimeout(timeout);
        const result = await response.json();
        if (result.data) {
            currentUserData = { name: result.data.name, username: result.data.username };
            return result.data.id;
        }
        return null;
    } catch (e) {
        clearTimeout(timeout);
        return null;
    }
}

async function fetchTweets() {
    if (!currentUserId) {
        currentUserId = await getUserId(currentTarget);
        if (!currentUserId) {
            console.log(`⚠️ No se pudo encontrar el ID para @${currentTarget}. El dashboard permanecerá vacío.`);
            fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 4));
            return;
        }
        console.log(`📡 ID obtenido para @${currentTarget}: ${currentUserId}. Limpiando Dashboard...`);
        cachedTweets = [];
        fs.writeFileSync(DATA_FILE, JSON.stringify([], null, 4));
    }

    console.log(`🔄 Sincronizando datos de @${currentTarget}...`);

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 12000);

    try {
        const response = await fetch(`https://api.twitter.com/2/users/${currentUserId}/tweets?max_results=20&tweet.fields=created_at,public_metrics,entities&expansions=attachments.media_keys&media.fields=url,preview_image_url,type,variants`, {
            headers: { 'Authorization': `Bearer ${BEARER_TOKEN}` },
            signal: controller.signal
        });

        clearTimeout(timeout);
        if (!response.ok) {
            const err = await response.json();
            console.error(`❌ Error de X API: ${err.title || err.detail}`);
            return;
        }
        const result = await response.json();
        const tweets = result.data || [];
        const media = result.includes?.media || [];

        let updated = false;

        tweets.forEach(tweet => {
            if (!cachedTweets.some(p => p.id === tweet.id)) {
                let mediaUrl = '';
                let previewImage = '';
                let postType = 'text';

                if (tweet.attachments && tweet.attachments.media_keys) {
                    const m = media.find(item => item.media_key === tweet.attachments.media_keys[0]);

                    if (m) {
                        if (m.type === 'video' || m.type === 'animated_gif') {
                            postType = 'video';
                            const mp4 = m.variants?.filter(v => v.content_type === 'video/mp4')
                                .sort((a, b) => (b.bit_rate || 0) - (a.bit_rate || 0))[0];

                            let mp4Url = mp4?.url || m.preview_image_url || '';
                            if (mp4Url.includes('?')) mp4Url = mp4Url.split('?')[0];

                            mediaUrl = mp4Url;
                            previewImage = m.preview_image_url || '';
                        } else {
                            postType = 'image';
                            mediaUrl = m.url || m.preview_image_url || '';
                        }
                    }
                }

                cachedTweets.unshift({
                    id: tweet.id,
                    timestamp: new Date(tweet.created_at).getTime(),
                    text: tweet.text,
                    author_name: currentUserData.name,
                    author_handle: `@${currentUserData.username}`,
                    hashtags: tweet.entities?.hashtags?.map(h => `#${h.tag}`) || [],
                    type: postType,
                    media: mediaUrl,
                    preview_image: previewImage,
                    likes: tweet.public_metrics.like_count,
                    retweets: tweet.public_metrics.retweet_count,
                    replies: tweet.public_metrics.reply_count,
                    reach: tweet.public_metrics.impression_count || (tweet.public_metrics.like_count * 15),
                    sentiment: 0.8
                });
                updated = true;
            }
        });

        if (updated) {
            cachedTweets.sort((a, b) => b.timestamp - a.timestamp);
            fs.writeFileSync(DATA_FILE, JSON.stringify(cachedTweets.slice(0, 100), null, 4));
            console.log(`✨ Dashboard actualizado en memoria para @${currentTarget}`);
        }
    } catch (e) {
        console.error('Error monitoreando X:', e.message);
    }
}

async function startMonitoring(username) {
    if (currentInterval) clearInterval(currentInterval);
    currentTarget = username.replace('@', '');
    currentUserId = null;
    console.log(`🚀 Iniciando monitoreo para: @${currentTarget}`);
    await fetchTweets();
    currentInterval = setInterval(fetchTweets, 60000); // Check every minute
}

// --- Server Implementation ---
const server = http.createServer(async (req, res) => {
    const parsedUrl = url.parse(req.url, true);
    let pathname = parsedUrl.pathname;

    // API Endpoint to change account
    if (pathname === '/api/monitor') {
        const username = parsedUrl.query.username;
        if (username) {
            // No await here - start in background so UI doesn't hang
            startMonitoring(username).catch(e => console.error('BG Monitor error:', e));
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ success: true, account: username }));
            return;
        }
    }

    // API Endpoint to get current config
    if (pathname === '/api/config') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
            currentTarget: `@${currentTarget}`,
            currentUserData: currentUserData
        }));
        return;
    }

    // API Endpoint to get data (optimized from memory)
    if (pathname === '/api/data') {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(cachedTweets));
        return;
    }

    // Static File Serving
    let relativePath = pathname === '/' ? 'index.html' : pathname.substring(1);
    let filePath = path.join(__dirname, relativePath);

    const extname = String(path.extname(filePath)).toLowerCase();
    const contentType = MIME_TYPES[extname] || 'application/octet-stream';

    fs.readFile(filePath, (error, content) => {
        if (error) {
            console.error(`Error sirviendo ${filePath}:`, error.message);
            res.writeHead(error.code === 'ENOENT' ? 404 : 500);
            res.end(error.code === 'ENOENT' ? 'Error 404: Archivo no encontrado' : 'Error 500: Server Error');
        } else {
            res.writeHead(200, { 'Content-Type': contentType });
            res.end(content, 'utf-8');
        }
    });
});

server.listen(PORT, () => {
    console.log(`\n🛸 SERVIDOR INTEGRADO ACTIVO`);
    console.log(`🔗 Ver dashboard en: http://localhost:${PORT}`);
    startMonitoring(currentTarget);
});
