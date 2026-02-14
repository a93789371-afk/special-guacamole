// ============================================
// SOCIAL ANALYTICS DASHBOARD - REAL-TIME ENGINE
// Monitoreo en tiempo real sin recargar la página
// ============================================

class SocialAnalyticsDashboard {
    constructor() {
        // Configuración inicial - SIN HARDCODING
        this.currentAccount = '@...';
        this.isStreamPaused = false;

        // Almacenamiento de datos en tiempo real
        this.posts = [];
        this.metricsHistory = [];
        this.trendingHashtags = new Map();
        this.contentTypes = {
            text: 0,
            image: 0,
            video: 0,
            link: 0
        };

        // Métricas actuales
        this.metrics = {
            totalEngagement: 0,
            totalReach: 0,
            sentiment: 0,
            postsPerHour: 0,
            likes: 0,
            retweets: 0,
            replies: 0
        };

        // Configuración de tiempo
        this.startTime = Date.now();
        this.updateInterval = 3000; // Nuevos posts cada 3 segundos
        this.metricsUpdateInterval = 1000; // Actualizar métricas cada segundo

        // Chart.js instance
        this.activityChart = null;

        this.init();
    }

    async init() {
        this.setupEventListeners();
        this.initializeChart();

        // Sincronizar con la cuenta que el servidor esté monitoreando
        try {
            const response = await fetch('/api/config');
            const config = await response.json();
            this.currentAccount = config.currentTarget;
            console.log(`📡 Sincronizado con el servidor: Monitoreando ${this.currentAccount}`);
        } catch (e) {
            console.warn('⚠️ No se pudo sincronizar configuración inicial');
        }

        this.updateAccountDisplay();
        this.loadData();
        this.startRealtimePolling();
        this.startMetricsCalculation();
    }

    // ============================================
    // EVENT LISTENERS
    // ============================================
    setupEventListeners() {
        // Cambiar cuenta
        const changeAccountBtn = document.getElementById('changeAccountBtn');
        const accountModal = document.getElementById('accountModal');
        const confirmBtn = document.getElementById('confirmBtn');
        const cancelBtn = document.getElementById('cancelBtn');
        const accountInput = document.getElementById('accountInput');

        changeAccountBtn.addEventListener('click', () => {
            accountModal.classList.add('active');
            accountInput.value = this.currentAccount;
            accountInput.focus();
        });

        cancelBtn.addEventListener('click', () => {
            accountModal.classList.remove('active');
        });

        confirmBtn.addEventListener('click', async () => {
            let inputVal = accountInput.value.trim();
            if (inputVal) {
                const username = inputVal.replace('@', '');
                const displayAccount = `@${username}`;

                // UI Feedback
                confirmBtn.textContent = 'Cambiando...';
                confirmBtn.disabled = true;

                try {
                    // 1. Tell server to change account
                    const response = await fetch(`/api/monitor?username=${username}`);
                    const result = await response.json();

                    if (result.success) {
                        this.currentAccount = displayAccount;

                        // 1. Cerrar al instante
                        accountModal.classList.remove('active');
                        confirmBtn.textContent = 'Confirmar';
                        confirmBtn.disabled = false;

                        // 2. Limpiar Dashboard y mostrar carga
                        this.resetDashboard();
                        this.updateAccountDisplay();
                        this.renderLoadingState();
                    }
                } catch (error) {
                    console.error('Error sincronizando con el servidor:', error);
                    confirmBtn.textContent = 'Confirmar';
                    confirmBtn.disabled = false;
                    alert('No se pudo conectar con el servidor de monitoreo.');
                }
            }
        });


        // Pausar/Reanudar stream
        const pauseBtn = document.getElementById('pauseBtn');
        const pauseIcon = document.getElementById('pauseIcon');

        pauseBtn.addEventListener('click', () => {
            this.isStreamPaused = !this.isStreamPaused;
            pauseIcon.textContent = this.isStreamPaused ? '▶️' : '⏸️';
        });

        // Filtros de tiempo
        const timeButtons = document.querySelectorAll('.time-btn');
        timeButtons.forEach(btn => {
            btn.addEventListener('click', () => {
                timeButtons.forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
                this.updateChartTimeRange(btn.dataset.range);
            });
        });

        // Sugerencias de cuentas
        const suggestionChips = document.querySelectorAll('.suggestion-chip');
        suggestionChips.forEach(chip => {
            chip.addEventListener('click', () => {
                const handle = chip.dataset.handle;
                accountInput.value = handle;
                // Pequeño feedback visual antes de confirmar automáticamente
                chip.style.transform = 'scale(0.95)';
                setTimeout(() => {
                    chip.style.transform = '';
                    confirmBtn.click(); // Disparar el flujo de confirmación normal
                }, 150);
            });
        });

        // Cerrar modal al hacer clic fuera
        accountModal.addEventListener('click', (e) => {
            if (e.target === accountModal) {
                accountModal.classList.remove('active');
            }
        });
    }

    // --- generateInitialData removed to avoid hardcoded information ---

    // ============================================
    // STREAM EN TIEMPO REAL - POLLING DE data.json
    // ============================================
    async loadData() {
        try {
            const response = await fetch('/api/data?' + Date.now());
            const newPosts = await response.json();

            // Invertir para mostrar de más nuevo a más viejo
            this.posts = newPosts.sort((a, b) => b.timestamp - a.timestamp);

            const stream = document.getElementById('postsStream');
            stream.innerHTML = '';

            this.posts.forEach(post => this.addPostToStream(post));
            this.calculateMetrics();
            this.updateAllVisuals();
            this.updateChart(true); // Poblado inicial de la gráfica
        } catch (error) {
            console.error('⚠️ Error cargando datos:', error);
        }
    }

    startRealtimePolling() {
        console.log('🚀 Sistema de monitoreo en tiempo real (3s) activado...');

        setInterval(async () => {
            if (this.isStreamPaused) return;

            try {
                const response = await fetch('/api/data?' + Date.now()); // Prevent cache
                const latestPosts = await response.json();

                // Buscar si hay posts nuevos (basado en el id único)
                latestPosts.forEach(post => {
                    const exists = this.posts.some(p => p.id === post.id);
                    if (!exists) {
                        console.log('✨ ¡Nuevo post detectado!', post.text.substring(0, 30));
                        this.posts.unshift(post);
                        this.addPostToStream(post, true); // true para animar
                        this.calculateMetrics();
                        this.updateAllVisuals(true);
                    }
                });
            } catch (error) {
                console.warn('Esperando datos...');
            }
        }, 3000); // Revisar cada 3 segundos para mayor fluidez
    }

    // El antiguo startRealtimeStream ha sido reemplazado por polling real.

    // ============================================
    // CÁLCULO DE MÉTRICAS AL VUELO
    // ============================================
    startMetricsCalculation() {
        setInterval(() => {
            // Actualizar "última actualización"
            document.getElementById('lastUpdate').textContent = 'Ahora';

            // Calcular velocidad de posts (tweets/hora, tweets/semana, tweets/mes)
            this.calculatePostVelocity();

            // Actualizar trending hashtags
            this.updateTrendingTopics();
        }, this.metricsUpdateInterval);
    }

    calculateMetrics() {
        // Reset métricas
        this.metrics = {
            totalEngagement: 0,
            totalReach: 0,
            sentiment: 0,
            postsPerHour: 0,
            likes: 0,
            retweets: 0,
            replies: 0
        };

        this.trendingHashtags.clear();
        this.contentTypes = { text: 0, image: 0, video: 0, link: 0 };

        // Calcular desde todos los posts
        this.posts.forEach(post => {
            this.metrics.likes += post.likes;
            this.metrics.retweets += post.retweets; this.metrics.replies += post.replies;
            this.metrics.totalReach += post.reach;
            this.metrics.sentiment += parseFloat(post.sentiment);

            // Contar tipos de contenido
            this.contentTypes[post.type]++;

            // Extraer hashtags
            post.hashtags.forEach(tag => {
                const count = this.trendingHashtags.get(tag) || 0;
                this.trendingHashtags.set(tag, count + 1);
            });
        });

        // Calcular engagement rate
        const totalInteractions = this.metrics.likes + this.metrics.retweets + this.metrics.replies;
        this.metrics.totalEngagement = this.metrics.totalReach > 0
            ? (totalInteractions / this.metrics.totalReach * 100).toFixed(2)
            : 0;

        // Calcular sentimiento promedio
        this.metrics.sentiment = this.posts.length > 0
            ? (this.metrics.sentiment / this.posts.length).toFixed(1)
            : 0;

        // Guardar en historial
        this.metricsHistory.push({
            timestamp: Date.now(),
            engagement: parseFloat(this.metrics.totalEngagement),
            reach: this.metrics.totalReach,
            sentiment: parseFloat(this.metrics.sentiment),
            posts: this.posts.length
        });

        // Mantener solo últimos 100 puntos
        if (this.metricsHistory.length > 100) {
            this.metricsHistory.shift();
        }
    }

    calculatePostVelocity() {
        const now = Date.now();
        const oneHour = 60 * 60 * 1000;
        const oneWeek = 7 * 24 * oneHour;
        const oneMonth = 30 * 24 * oneHour;

        // Tweets por hora
        const postsLastHour = this.posts.filter(p => (now - p.timestamp) < oneHour).length;
        const postsLastWeek = this.posts.filter(p => (now - p.timestamp) < oneWeek).length;
        const postsLastMonth = this.posts.filter(p => (now - p.timestamp) < oneMonth).length;

        this.metrics.postsPerHour = postsLastHour;
        this.metrics.postsPerWeek = postsLastWeek;
        this.metrics.postsPerMonth = postsLastMonth;
    }

    // ============================================
    // ACTUALIZACIÓN VISUAL CON ANIMACIONES
    // ============================================
    updateAllVisuals(animated = false) {
        this.updateKPIs(animated);
        this.updateEngagementBreakdown(animated);
        this.updateTrendingTopics();
        this.updateContentAnalysis();
        this.updateChart();
    }

    updateKPIs(animated) {
        // Engagement Rate
        const engagementEl = document.getElementById('engagementRate');
        this.animateValue(engagementEl, engagementEl.textContent, `${this.metrics.totalEngagement}%`, animated);

        // Total Reach
        const reachEl = document.getElementById('totalReach');
        this.animateValue(reachEl, reachEl.textContent, this.formatNumber(this.metrics.totalReach), animated);

        // Sentiment
        const sentimentEl = document.getElementById('sentimentScore');
        this.animateValue(sentimentEl, sentimentEl.textContent, this.metrics.sentiment, animated);

        // Update sentiment bar
        const sentimentBar = document.getElementById('sentimentBar');
        const sentimentPercent = ((parseFloat(this.metrics.sentiment) + 1) / 2) * 100; // Convert -1 to 1 scale to 0-100%
        sentimentBar.style.setProperty('--sentiment-width', `${sentimentPercent}%`);
        sentimentBar.style.cssText = `background: linear-gradient(to right, 
            ${sentimentPercent < 50 ? '#f5576c' : '#43e97b'} ${sentimentPercent}%, 
            rgba(255,255,255,0.1) ${sentimentPercent}%)`;

        // Velocity (posts por hora)
        const velocityEl = document.getElementById('postVelocity');
        this.animateValue(velocityEl, velocityEl.textContent, this.metrics.postsPerHour, animated);

        // Velocity indicator
        this.updateVelocityIndicator();

        // Changes (simulado)
        this.updateChanges();

        // Sparklines
        this.updateSparklines();
    }

    updateVelocityIndicator() {
        const indicator = document.getElementById('velocityIndicator');
        const velocity = this.metrics.postsPerHour;

        let bars = '';
        const maxBars = 10;
        const activeBars = Math.min(Math.ceil(velocity / 2), maxBars);

        for (let i = 0; i < maxBars; i++) {
            const isActive = i < activeBars;
            const height = 5 + (i * 3);
            bars += `<div style="width: 4px; height: ${height}px; background: ${isActive ? '#43e97b' : 'rgba(255,255,255,0.1)'}; border-radius: 2px; transition: all 0.3s ease;"></div>`;
        }

        indicator.innerHTML = bars;
        indicator.style.display = 'flex';
        indicator.style.gap = '2px';
        indicator.style.alignItems = 'flex-end';
    }

    updateChanges() {
        // Calcular cambios (últimos 10 posts vs anteriores)
        const recent = this.posts.slice(0, 10);
        const previous = this.posts.slice(10, 20);

        if (previous.length > 0) {
            const recentEngagement = recent.reduce((sum, p) => sum + p.likes + p.retweets + p.replies, 0) / recent.length;
            const prevEngagement = previous.reduce((sum, p) => sum + p.likes + p.retweets + p.replies, 0) / previous.length;
            const engagementChange = ((recentEngagement - prevEngagement) / prevEngagement * 100).toFixed(1);

            const engagementChangeEl = document.getElementById('engagementChange');
            engagementChangeEl.innerHTML = `
                <span class="arrow">${engagementChange >= 0 ? '↗' : '↘'}</span>
                <span>${engagementChange >= 0 ? '+' : ''}${engagementChange}%</span>
            `;
            engagementChangeEl.className = `kpi-change ${engagementChange >= 0 ? 'positive' : 'negative'}`;

            const recentReach = recent.reduce((sum, p) => sum + p.reach, 0);
            const prevReach = previous.reduce((sum, p) => sum + p.reach, 0);
            const reachChange = recentReach - prevReach;

            const reachChangeEl = document.getElementById('reachChange');
            reachChangeEl.innerHTML = `
                <span class="arrow">${reachChange >= 0 ? '↗' : '↘'}</span>
                <span>${reachChange >= 0 ? '+' : ''}${this.formatNumber(reachChange)}</span>
            `;
            reachChangeEl.className = `kpi-change ${reachChange >= 0 ? 'positive' : 'negative'}`;
        }
    }

    updateSparklines() {
        // Simple sparklines usando CSS
        const engagementData = this.metricsHistory.slice(-20).map(m => m.engagement);
        const reachData = this.metricsHistory.slice(-20).map(m => m.reach);

        this.renderSparkline('engagementSparkline', engagementData, '#667eea');
        this.renderSparkline('reachSparkline', reachData, '#4facfe');
    }

    renderSparkline(elementId, data, color) {
        const el = document.getElementById(elementId);
        if (!data.length) return;

        const max = Math.max(...data);
        const min = Math.min(...data);
        const range = max - min || 1;

        const width = 100 / data.length;
        let html = '<div style="display: flex; align-items: flex-end; height: 100%; gap: 2px;">';

        data.forEach(value => {
            const height = ((value - min) / range * 100) || 10;
            html += `<div style="flex: 1; height: ${height}%; background: ${color}; border-radius: 2px; opacity: 0.7; transition: all 0.3s ease;"></div>`;
        });

        html += '</div>';
        el.innerHTML = html;
    }

    updateEngagementBreakdown(animated) {
        const total = this.metrics.likes + this.metrics.retweets + this.metrics.replies || 1;

        const likesPercent = (this.metrics.likes / total * 100);
        const retweetsPercent = (this.metrics.retweets / total * 100);
        const repliesPercent = (this.metrics.replies / total * 100);

        this.animateBar('likesBar', likesPercent);
        this.animateBar('retweetsBar', retweetsPercent);
        this.animateBar('repliesBar', repliesPercent);

        document.getElementById('likesValue').textContent = this.formatNumber(this.metrics.likes);
        document.getElementById('retweetsValue').textContent = this.formatNumber(this.metrics.retweets);
        document.getElementById('repliesValue').textContent = this.formatNumber(this.metrics.replies);
    }

    updateTrendingTopics() {
        const trendingList = document.getElementById('trendingList');

        // Ordenar hashtags por frecuencia
        const sorted = Array.from(this.trendingHashtags.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 8);

        if (sorted.length === 0) {
            trendingList.innerHTML = `
                <div style="padding: 2.5rem; text-align: center; color: rgba(255,255,255,0.3); font-size: 0.9rem;">
                    <div style="font-size: 2rem; margin-bottom: 1rem; opacity: 0.5;">📉</div>
                    No se detectaron hashtags en los posts recientes de esta cuenta.
                </div>
            `;
            return;
        }

        const maxCount = sorted[0][1];

        trendingList.innerHTML = sorted.map(([tag, count], index) => {
            const percent = (count / maxCount * 100);
            return `
                <div class="trending-item" style="animation-delay: ${index * 0.05}s">
                    <div class="trending-rank">#${index + 1}</div>
                    <div class="trending-content">
                        <div class="trending-hashtag">${tag}</div>
                        <div class="trending-count">${count} menciones</div>
                    </div>
                    <div class="trending-bar">
                        <div class="trending-bar-fill" style="width: ${percent}%"></div>
                    </div>
                </div>
            `;
        }).join('');
    }

    updateContentAnalysis() {
        // Tipos de contenido
        const contentChart = document.getElementById('contentTypeChart');
        const total = Object.values(this.contentTypes).reduce((a, b) => a + b, 0) || 1;

        const types = [
            { label: '📝 Texto', value: this.contentTypes.text, color: '#667eea' },
            { label: '🖼️ Imagen', value: this.contentTypes.image, color: '#4facfe' },
            { label: '🎥 Video', value: this.contentTypes.video, color: '#f5576c' },
            { label: '🔗 Link', value: this.contentTypes.link, color: '#43e97b' }
        ];

        contentChart.innerHTML = types.map(type => {
            const percent = (type.value / total * 100).toFixed(1);
            return `
                <div class="content-type-item">
                    <div class="content-type-label">${type.label}</div>
                    <div class="content-type-bar">
                        <div class="content-type-bar-fill" style="width: ${percent}%; background: ${type.color};">
                            ${percent}%
                        </div>
                    </div>
                </div>
            `;
        }).join('');

        // Word cloud
        this.updateWordCloud();
    }

    updateWordCloud() {
        const wordCloudEl = document.getElementById('wordCloud');

        // Extraer palabras clave de posts
        const words = new Map();
        const stopWords = ['el', 'la', 'de', 'en', 'y', 'a', 'los', 'las', 'del', 'que', 'es', 'un', 'una', 'por', 'con', 'para'];

        this.posts.forEach(post => {
            const postWords = post.text.toLowerCase().split(/\s+/);
            postWords.forEach(word => {
                word = word.replace(/[^\w]/g, '');
                if (word.length > 3 && !stopWords.includes(word)) {
                    words.set(word, (words.get(word) || 0) + 1);
                }
            });
        });

        const topWords = Array.from(words.entries())
            .sort((a, b) => b[1] - a[1])
            .slice(0, 15);

        wordCloudEl.innerHTML = topWords.map(([word, count], index) => {
            const size = 0.75 + (count / topWords[0][1] * 0.75);
            return `
                <span class="word-tag" style="font-size: ${size}rem; animation-delay: ${index * 0.05}s">
                    ${word}
                </span>
            `;
        }).join('');
    }

    resetDashboard() {
        this.posts = [];
        this.metricsHistory = [];
        this.trendingHashtags = new Map();
        this.contentTypes = { text: 0, image: 0, video: 0, link: 0 };

        this.calculateMetrics();
        this.updateAllVisuals();
        if (this.activityChart) {
            this.activityChart.data.labels = [];
            this.activityChart.data.datasets.forEach(ds => ds.data = []);
            this.activityChart.update();
        }
    }

    renderLoadingState() {
        const stream = document.getElementById('postsStream');
        if (!stream) return;
        stream.innerHTML = `
            <div style="padding: 5rem 2rem; text-align: center; color: rgba(255,255,255,0.4);">
                <div class="loader-spinner" style="width: 45px; height: 45px; border: 3px solid rgba(255,255,255,0.05); border-top-color: #667eea; border-radius: 50%; margin: 0 auto 1.5rem; animation: spin 1s linear infinite;"></div>
                <div style="font-size: 1.2rem; font-weight: 600; color: var(--text-primary); margin-bottom: 0.5rem; text-shadow: 0 0 20px rgba(102,126,234,0.3);">Sincronizando con X...</div>
                <p style="font-size: 0.95rem; opacity: 0.7;">Conectando con la cuenta ${this.currentAccount}</p>
            </div>
            <style>
                @keyframes spin { to { transform: rotate(360deg); } }
            </style>
        `;
    }

    // ============================================
    // STREAM DE POSTS - ACTUALIZACIÓN EN VIVO
    addPostToStream(post, isNew = false) {
        const stream = document.getElementById('postsStream');
        if (!stream) return;

        const postEl = document.createElement('div');
        postEl.className = `post-item ${isNew ? 'new animate-in' : ''}`;

        // Generar contenido de medios según el tipo
        let mediaHTML = '';
        const isCinemaPost = post.id === '2022445846613176429' || post.text.includes('cine nacional') || post.text.includes('doblaje mexicano');

        if (post.type === 'image' && post.media) {
            mediaHTML = `
                <div class="post-media">
                    <img src="${post.media}" alt="Post image" class="post-image">
                </div>
            `;
        } else if (post.type === 'video' && post.media) {
            // Revertido a miniaturas estáticas por solicitud del usuario para mejor compatibilidad
            mediaHTML = `
                <div class="post-media video">
                    <img src="${post.preview_image || post.media}" alt="Video thumbnail" class="post-image">
                    <div class="video-overlay">
                        <div class="play-button">▶</div>
                    </div>
                </div>
            `;
        } else if (post.type === 'link' && post.media) {
            mediaHTML = `
                <div class="post-link-card">
                    <div class="link-title">${post.media.title}</div>
                    <div class="link-description">${post.media.description}</div>
                    <div class="link-url">🔗 ${post.media.url}</div>
                </div>
            `;
        }

        const date = new Date(post.timestamp);
        const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const dateStr = date.toLocaleDateString([], { day: '2-digit', month: 'short' });

        postEl.innerHTML = `
            <div class="post-header">
                <div class="post-user-info">
                    <div class="post-user-details">
                        <span class="post-name">${post.author_name || this.currentAccount.replace('@', '')}</span>
                        <span class="post-handle">${post.author_handle || this.currentAccount}</span>
                    </div>
                </div>
                <div class="post-time">${dateStr} · ${timeStr}</div>
            </div>
            <div class="post-content">
                <p class="post-text">${post.text}</p>
                <div class="post-hashtags">
                    ${post.hashtags ? post.hashtags.map(h => `<span class="hashtag">${h}</span>`).join(' ') : ''}
                </div>
            </div>
            ${mediaHTML}
            <div class="post-footer">
                <span class="post-stat">❤️ ${post.likes.toLocaleString()}.&nbsp;&nbsp;&nbsp;&nbsp;🔄 ${post.retweets.toLocaleString()}&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;💬 ${post.replies.toLocaleString()}.&nbsp;&nbsp;&nbsp;📊 ${post.reach.toLocaleString()}</span>
            </div>
        `;

        if (isNew) {
            stream.prepend(postEl);
        } else {
            // Al cargar inicialmente, el array ya viene ordenado de más nuevo a viejo
            // Así que appendChild los pone en ese orden (el más nuevo arriba, el siguiente debajo, etc)
            stream.appendChild(postEl);
        }

        // Remover badge "NUEVO" después de 5 segundos
        setTimeout(() => {
            postEl.classList.remove('new');
            const badge = postEl.querySelector('.post-new-badge');
            if (badge) badge.remove();
        }, 5000);

        // Mantener solo últimos 20 posts visibles
        while (stream.children.length > 20) {
            stream.removeChild(stream.lastChild);
        }
    }

    // ============================================
    // CHART.JS - GRÁFICA DE ACTIVIDAD
    // ============================================
    initializeChart() {
        const ctx = document.getElementById('activityChart').getContext('2d');

        this.activityChart = new Chart(ctx, {
            type: 'line',
            data: {
                labels: [],
                datasets: [
                    {
                        label: 'Engagement',
                        data: [],
                        borderColor: '#667eea',
                        backgroundColor: 'rgba(102, 126, 234, 0.1)',
                        borderWidth: 2,
                        tension: 0.4,
                        fill: true,
                        pointRadius: 0,
                        pointHoverRadius: 6
                    },
                    {
                        label: 'Alcance',
                        data: [],
                        borderColor: '#4facfe',
                        backgroundColor: 'rgba(79, 172, 254, 0.1)',
                        borderWidth: 2,
                        tension: 0.4,
                        fill: true,
                        pointRadius: 0,
                        pointHoverRadius: 6,
                        yAxisID: 'y1'
                    }
                ]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                interaction: {
                    mode: 'index',
                    intersect: false
                },
                plugins: {
                    legend: {
                        display: true,
                        labels: {
                            color: '#a0aec0',
                            font: {
                                family: 'Inter',
                                size: 12
                            }
                        }
                    },
                    tooltip: {
                        backgroundColor: 'rgba(21, 25, 51, 0.9)',
                        titleColor: '#fff',
                        bodyColor: '#a0aec0',
                        borderColor: '#667eea',
                        borderWidth: 1,
                        padding: 12,
                        displayColors: true
                    }
                },
                scales: {
                    x: {
                        grid: {
                            color: 'rgba(102, 126, 234, 0.1)',
                            drawBorder: false
                        },
                        ticks: {
                            color: '#718096',
                            font: {
                                family: 'Inter',
                                size: 11
                            }
                        }
                    },
                    y: {
                        type: 'linear',
                        display: true,
                        position: 'left',
                        grid: {
                            color: 'rgba(102, 126, 234, 0.1)',
                            drawBorder: false
                        },
                        ticks: {
                            color: '#718096',
                            font: {
                                family: 'Inter',
                                size: 11
                            }
                        }
                    },
                    y1: {
                        type: 'linear',
                        display: true,
                        position: 'right',
                        grid: {
                            drawOnChartArea: false
                        },
                        ticks: {
                            color: '#718096',
                            font: {
                                family: 'Inter',
                                size: 11
                            }
                        }
                    }
                },
                animation: {
                    duration: 750,
                    easing: 'easeInOutQuart'
                }
            }
        });
    }

    updateChart() {
        const data = this.metricsHistory.slice(-20);

        this.activityChart.data.labels = data.map(m => this.formatTime(m.timestamp));
        this.activityChart.data.datasets[0].data = data.map(m => m.engagement);
        this.activityChart.data.datasets[1].data = data.map(m => m.reach / 100); // Scale down for visibility

        this.activityChart.update('none'); // Update without animation for real-time feel
    }

    updateChartTimeRange(range) {
        // Filter data based on time range
        const ranges = {
            '1h': 60 * 60 * 1000,
            '6h': 6 * 60 * 60 * 1000,
            '24h': 24 * 60 * 60 * 1000,
            '7d': 7 * 24 * 60 * 60 * 1000
        };

        const now = Date.now();
        const filtered = this.metricsHistory.filter(m => (now - m.timestamp) < ranges[range]);

        this.activityChart.data.labels = filtered.map(m => this.formatTime(m.timestamp));
        this.activityChart.data.datasets[0].data = filtered.map(m => m.engagement);
        this.activityChart.data.datasets[1].data = filtered.map(m => m.reach / 100);

        this.activityChart.update();
    }

    // ============================================
    // GENERADORES DE DATOS SIMULADOS
    // ============================================
    generatePost(timestamp, isNew = false) {
        // PUBLICACIONES REALES de @Claudiashein (14 de Febrero de 2026)
        const templates = [
            { text: 'Presentamos dos iniciativas de ley para fortalecer el apoyo al cine nacional y proteger el doblaje mexicano frente a la inteligencia artificial; estas industrias son muy especiales en nuestro país. En México existe una creatividad excepcional; por eso impulsaremos esta industria. 🎬🇲🇽', hashtags: ['#CineNacional', '#DoblajeMexicano'] },
            { text: 'Hoy hablamos sobre la reducción de concesiones mineras y la conservación de Áreas Naturales Protegidas. 🌳🏞️', hashtags: ['#MedioAmbiente', '#ConservaciónNatural'] },
            { text: 'Hoy entregamos más viviendas en Sonora y Quintana Roo. Continuamos construyendo el México que merecemos. 🏠✨', hashtags: ['#Vivienda', '#Sonora', '#QuintanaRoo'] },
            { text: 'En 16 meses de gobierno, disminuimos 42 por ciento el homicidio doloso; significa 36 personas menos cada día desde septiembre 2024. Vamos avanzando. 📊🇲🇽', hashtags: ['#Seguridad', '#México'] },
            { text: 'Reafirmamos el compromiso de servir al pueblo y proteger la soberanía nacional: Presidenta en el 111 Aniversario de la Fuerza Aérea Mexicana. 🛩️✈️', hashtags: ['#FuerzaAérea', '#111Aniversario'] },
            { text: 'Felicito a @MiaMottley por su victoria en Barbados y a @AntonioSeguro en Portugal. México fortalece sus lazos diplomáticos con el mundo. 🌎🤝', hashtags: ['#Diplomacia', '#México'] },
            { text: 'La transparencia y la rendición de cuentas son pilares de nuestro gobierno. 📊', hashtags: ['#Transparencia', '#México'] },
            { text: 'El trabajo en equipo y la participación ciudadana son clave para el progreso. 🤝', hashtags: ['#Participación', '#Progreso'] }
        ];

        const template = templates[Math.floor(Math.random() * templates.length)];
        const types = ['text', 'text', 'image', 'video', 'link'];
        const type = types[Math.floor(Math.random() * types.length)];

        // Generar URLs de medios según el tipo usando las imágenes generadas
        let media = null;

        // Array de imágenes reales generadas con IA
        const realImages = [
            'file:///Users/macbooklp/.gemini/antigravity/brain/f2e8c2b0-447a-4d8b-8f6d-3cad8759720c/government_event_1_1771043311598.png',
            'file:///Users/macbooklp/.gemini/antigravity/brain/f2e8c2b0-447a-4d8b-8f6d-3cad8759720c/social_program_2_1771043330571.png',
            'file:///Users/macbooklp/.gemini/antigravity/brain/f2e8c2b0-447a-4d8b-8f6d-3cad8759720c/infrastructure_project_3_1771043346402.png',
            'file:///Users/macbooklp/.gemini/antigravity/brain/f2e8c2b0-447a-4d8b-8f6d-3cad8759720c/meeting_officials_4_1771043362282.png',
            'file:///Users/macbooklp/.gemini/antigravity/brain/f2e8c2b0-447a-4d8b-8f6d-3cad8759720c/community_visit_5_1771043378157.png'
        ];

        if (type === 'image') {
            // Usar una de las fotos reales generadas
            media = realImages[Math.floor(Math.random() * realImages.length)];
        } else if (type === 'video') {
            // Para videos, usar la misma imagen con overlay de play
            media = realImages[Math.floor(Math.random() * realImages.length)];
        } else if (type === 'link') {
            media = {
                url: 'https://www.gob.mx',
                title: 'Gobierno de México - Programa de Bienestar',
                description: 'Conoce más sobre los programas sociales y de desarrollo.'
            };
        }

        return {
            id: Math.random().toString(36).substr(2, 9),
            timestamp: timestamp,
            text: template.text,
            hashtags: template.hashtags,
            type: type,
            media: media,
            likes: Math.floor(Math.random() * 15000) + 2000,
            retweets: Math.floor(Math.random() * 3000) + 500,
            replies: Math.floor(Math.random() * 1000) + 100,
            reach: Math.floor(Math.random() * 50000) + 10000,
            sentiment: (Math.random() * 1.5 - 0.25).toFixed(2), // Mostly positive
            isNew: isNew
        };
    }

    // ============================================
    // UTILIDADES
    // ============================================
    animateValue(element, from, to, animated = true) {
        if (!animated) {
            element.textContent = to;
            return;
        }

        element.classList.add('value-updating');
        setTimeout(() => {
            element.textContent = to;
            element.classList.remove('value-updating');
        }, 100);
    }

    animateBar(elementId, targetWidth) {
        const bar = document.getElementById(elementId);
        bar.style.width = `${targetWidth}%`;
    }

    formatNumber(num) {
        if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
        if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
        return num.toString();
    }

    formatTime(timestamp) {
        const date = new Date(timestamp);
        const now = new Date();
        const diff = now - date;

        const minutes = Math.floor(diff / 60000);
        const hours = Math.floor(diff / 3600000);
        const days = Math.floor(diff / 86400000);

        if (minutes < 1) return 'Ahora';
        if (minutes < 60) return `Hace ${minutes}m`;
        if (hours < 24) return `Hace ${hours}h`;
        return `Hace ${days}d`;
    }

    updateAccountDisplay() {
        document.getElementById('accountName').textContent = this.currentAccount;
    }

}

// ============================================
// INICIALIZAR DASHBOARD
// ============================================
function initDashboard() {
    console.log('%c🚀 INITIALIZING DASHBOARD...', 'color: yellow; font-size: 16px; font-weight: bold;');
    console.log('%cDocument ready state:', document.readyState);

    const dashboard = new SocialAnalyticsDashboard();

    // Exponer para debugging
    window.dashboard = dashboard;

    console.log('%c📊 Social Analytics Dashboard', 'color: #667eea; font-size: 20px; font-weight: bold;');
    console.log('%cMonitoreando: @Claudiashein', 'color: #43e97b; font-size: 14px;');
    console.log('%cDatos actualizándose en tiempo real...', 'color: #4facfe; font-size: 12px;');
    console.log('%c✅ Dashboard initialized successfully!', 'color: green; font-size: 14px; font-weight: bold;');
}

// Ejecutar inmediatamente si el DOM ya está listo, o esperar si no
if (document.readyState === 'loading') {
    console.log('%c⏳ DOM is still loading, adding event listener...', 'color: orange');
    document.addEventListener('DOMContentLoaded', initDashboard);
} else {
    console.log('%c✅ DOM already loaded, initializing immediately...', 'color: green');
    initDashboard();
}

