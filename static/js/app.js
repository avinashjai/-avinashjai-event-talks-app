// ==========================================================================
// Application State
// ==========================================================================
let state = {
    releases: [],
    filteredReleases: [],
    activeCategory: 'all',
    searchQuery: '',
    selectedRelease: null
};

// SVG Progress Ring Configurations
const CIRCUMFERENCE = 2 * Math.PI * 12; // 75.398

// ==========================================================================
// DOM Elements
// ==========================================================================
document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

function initApp() {
    // Fetch initial release notes
    fetchReleases();

    // Bind event listeners
    document.getElementById('refresh-btn').addEventListener('click', () => {
        fetchReleases(true);
    });

    document.getElementById('search-input').addEventListener('input', handleSearch);
    
    // Category Pills
    const pills = document.querySelectorAll('.category-pills .pill');
    pills.forEach(pill => {
        pill.addEventListener('click', (e) => {
            pills.forEach(p => p.classList.remove('active'));
            e.currentTarget.classList.add('active');
            state.activeCategory = e.currentTarget.getAttribute('data-category');
            filterAndRender();
        });
    });

    // Stats card filtering
    const statCards = document.querySelectorAll('.stats-bar .stat-card');
    statCards.forEach(card => {
        card.addEventListener('click', (e) => {
            const category = e.currentTarget.getAttribute('data-filter');
            // Update active pill UI
            const targetPill = document.querySelector(`.category-pills .pill[data-category="${category}"]`);
            if (targetPill) {
                pills.forEach(p => p.classList.remove('active'));
                targetPill.classList.add('active');
                state.activeCategory = category;
                filterAndRender();
                // Smooth scroll to toolbar/grid if needed
                document.querySelector('.toolbar').scrollIntoView({ behavior: 'smooth' });
            }
        });
    });

    // Twitter Composer Modal
    document.getElementById('close-modal-btn').addEventListener('click', closeTweetModal);
    document.getElementById('tweet-textarea').addEventListener('input', handleTweetInput);
    document.getElementById('send-tweet-btn').addEventListener('click', submitTweet);

    // Close modal if user clicks outside content card
    const modal = document.getElementById('tweet-modal');
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeTweetModal();
        }
    });

    // Esc key closes modal
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && modal.classList.contains('active')) {
            closeTweetModal();
        }
    });
}

// ==========================================================================
// API Operations (Fetch & Refresh)
// ==========================================================================
async function fetchReleases(forceRefresh = false) {
    const refreshBtn = document.getElementById('refresh-btn');
    const spinner = document.getElementById('spinner-icon');
    const shimmer = document.getElementById('shimmer-loader');
    const grid = document.getElementById('release-notes-grid');
    const emptyState = document.getElementById('empty-state');

    // 1. Loading UI State
    refreshBtn.disabled = true;
    spinner.classList.add('refreshing');
    shimmer.classList.remove('hidden');
    grid.classList.add('hidden');
    emptyState.classList.add('hidden');

    try {
        const url = forceRefresh ? '/api/releases?refresh=true' : '/api/releases';
        const response = await fetch(url);
        
        if (!response.ok) {
            throw new Error(`Failed to fetch updates. Status: ${response.status}`);
        }
        
        const resData = await response.json();
        
        if (resData.status === 'success') {
            state.releases = resData.data;
            updateLastUpdated(resData.updated_at);
            updateStats();
            filterAndRender();
            
            if (forceRefresh) {
                showToast('Release notes feed successfully updated!', 'success');
            }
        } else {
            throw new Error(resData.message || 'Unknown server error');
        }
        
    } catch (error) {
        console.error('API Error:', error);
        showToast(`Error fetching release notes: ${error.message}`, 'error');
        // Render whatever we have in state
        filterAndRender();
    } finally {
        // 2. Clear Loading UI State
        refreshBtn.disabled = false;
        spinner.classList.remove('refreshing');
        shimmer.classList.add('hidden');
    }
}

// ==========================================================================
// Search & Filter Algorithms
// ==========================================================================
function handleSearch(e) {
    state.searchQuery = e.target.value.toLowerCase().trim();
    filterAndRender();
}

function filterAndRender() {
    const grid = document.getElementById('release-notes-grid');
    const emptyState = document.getElementById('empty-state');

    // Filter Logic
    state.filteredReleases = state.releases.filter(item => {
        // 1. Category Filter
        const matchesCategory = (state.activeCategory === 'all' || 
                                 item.type.toLowerCase() === state.activeCategory.toLowerCase());
        
        // 2. Search Text Filter (checks date, type, html contents, and cleaned text)
        const textToSearch = `${item.date} ${item.type} ${item.content_text}`.toLowerCase();
        const matchesSearch = !state.searchQuery || textToSearch.includes(state.searchQuery);

        return matchesCategory && matchesSearch;
    });

    // Render Stage
    grid.innerHTML = '';
    
    if (state.filteredReleases.length === 0) {
        grid.classList.add('hidden');
        emptyState.classList.remove('hidden');
    } else {
        emptyState.classList.add('hidden');
        grid.classList.remove('hidden');
        
        state.filteredReleases.forEach(item => {
            const card = createReleaseCard(item);
            grid.appendChild(card);
        });
    }
}

// ==========================================================================
// Card Rendering Component
// ==========================================================================
function createReleaseCard(item) {
    const card = document.createElement('div');
    card.className = `release-card category-${item.type.toLowerCase()}`;
    card.id = `card-${item.id}`;

    // Color-code categories
    let badgeClass = 'badge-update';
    const typeLower = item.type.toLowerCase();
    if (typeLower.includes('feature')) badgeClass = 'badge-feature';
    else if (typeLower.includes('announcement') || typeLower.includes('notice')) badgeClass = 'badge-announcement';
    else if (typeLower.includes('issue') || typeLower.includes('bug')) badgeClass = 'badge-issue';
    else if (typeLower.includes('deprecation')) badgeClass = 'badge-deprecation';

    card.innerHTML = `
        <div class="card-header-row">
            <div class="card-meta">
                <span class="card-date"><i class="fa-regular fa-calendar-days text-muted"></i> ${item.date}</span>
                <span class="badge ${badgeClass}">${item.type}</span>
            </div>
            <a href="${item.link}" target="_blank" rel="noopener" class="btn-original-link" title="Open source Google documentation">
                Source <i class="fa-solid fa-arrow-up-right-from-square"></i>
            </a>
        </div>
        <div class="card-body">
            ${item.content_html}
        </div>
        <div class="card-actions">
            <button class="btn-tweet-action" onclick="openTweetModal('${item.id}')" title="Compose a Tweet about this update">
                <i class="fa-brands fa-x-twitter"></i> Tweet Update
            </button>
        </div>
    `;

    return card;
}

// ==========================================================================
// Statistics Card Updates
// ==========================================================================
function updateStats() {
    const total = state.releases.length;
    const features = state.releases.filter(r => r.type.toLowerCase().includes('feature')).length;
    const announcements = state.releases.filter(r => r.type.toLowerCase().includes('announcement') || r.type.toLowerCase().includes('notice')).length;
    const issues = state.releases.filter(r => r.type.toLowerCase().includes('issue') || r.type.toLowerCase().includes('bug')).length;

    animateCounter('stat-total', total);
    animateCounter('stat-features', features);
    animateCounter('stat-announcements', announcements);
    animateCounter('stat-issues', issues);
}

function animateCounter(id, targetValue) {
    const element = document.getElementById(id);
    if (!element) return;
    
    let current = 0;
    const duration = 800; // ms
    const stepTime = Math.max(Math.floor(duration / (targetValue || 1)), 15);
    
    if (targetValue === 0) {
        element.innerText = '0';
        return;
    }

    const timer = setInterval(() => {
        current += Math.ceil(targetValue / 20);
        if (current >= targetValue) {
            element.innerText = targetValue;
            clearInterval(timer);
        } else {
            element.innerText = current;
        }
    }, stepTime);
}

function updateLastUpdated(timestamp) {
    const element = document.getElementById('last-updated-text');
    if (!element) return;

    if (!timestamp) {
        element.innerText = 'Check feed failed';
        return;
    }

    const date = new Date(timestamp * 1000);
    const options = { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true };
    const formattedTime = date.toLocaleTimeString([], options);
    element.innerText = `Live Feed (Synced at ${formattedTime})`;
}

// ==========================================================================
// Twitter / X Integration & Composer Modal
// ==========================================================================
function openTweetModal(id) {
    const item = state.releases.find(r => r.id === id);
    if (!item) return;

    state.selectedRelease = item;

    // Populate metadata previews
    document.getElementById('tweet-preview-date').innerText = item.date;
    
    const badge = document.getElementById('tweet-preview-badge');
    badge.innerText = item.type;
    badge.className = 'badge'; // Reset class
    const typeLower = item.type.toLowerCase();
    if (typeLower.includes('feature')) badge.classList.add('badge-feature');
    else if (typeLower.includes('announcement')) badge.classList.add('badge-announcement');
    else if (typeLower.includes('issue')) badge.classList.add('badge-issue');
    else if (typeLower.includes('deprecation')) badge.classList.add('badge-deprecation');
    else badge.classList.add('badge-update');

    document.getElementById('tweet-preview-text').innerText = item.content_text;

    // Compose prefilled draft text (smart truncation to fit Twitter 280-char limit)
    // Formula: Intro text (~60 chars) + hashtags (~25 chars) + URL t.co auto-convert (23 chars) = ~110 chars
    // Leaving around 170 characters of pure update description text
    const dateFormatted = item.date;
    const typeLabel = item.type.toUpperCase();
    const sourceUrl = item.link || "https://cloud.google.com/bigquery";
    
    const intro = `BigQuery ${typeLabel} (${dateFormatted}): `;
    const hashtags = ` #BigQuery #GoogleCloud`;
    
    // Calculate space left for the description
    // Twitter counts any URL as exactly 23 characters
    const reservedLength = intro.length + hashtags.length + 23 + 4; // 4 extra space chars
    const maxDescLength = 280 - reservedLength;
    
    let description = item.content_text;
    if (description.length > maxDescLength) {
        description = description.substring(0, maxDescLength - 3).trim() + "...";
    }

    const prefilledText = `${intro}"${description}"${hashtags}\n\n${sourceUrl}`;
    
    const textarea = document.getElementById('tweet-textarea');
    textarea.value = prefilledText;

    // Update modal inputs
    handleTweetInput();

    // Toggle Modal active class
    const modal = document.getElementById('tweet-modal');
    modal.classList.add('active');
}

function closeTweetModal() {
    const modal = document.getElementById('tweet-modal');
    modal.classList.remove('active');
    state.selectedRelease = null;
}

function handleTweetInput() {
    const textarea = document.getElementById('tweet-textarea');
    const text = textarea.value;
    
    // Compute tweet length accounting for Twitter's 23-char link policy
    const tweetLen = getTwitterLength(text);
    const charsRemaining = 280 - tweetLen;

    // Update counter text
    const counterEl = document.getElementById('char-counter');
    counterEl.innerText = charsRemaining;

    // Update circular progress bar
    const circle = document.getElementById('progress-circle');
    const percentage = Math.max(0, Math.min(100, (tweetLen / 280) * 100));
    
    // Stroke dashoffset: Circumference = 75.4
    // 0% filled => dashoffset = 75.4, 100% filled => dashoffset = 0
    const strokeOffset = CIRCUMFERENCE - (percentage / 100) * CIRCUMFERENCE;
    circle.style.strokeDashoffset = strokeOffset;

    // Color code boundary limits
    if (charsRemaining < 0) {
        circle.style.stroke = '#ef4444'; // Red
        counterEl.style.color = '#ef4444';
        document.getElementById('send-tweet-btn').disabled = true;
    } else if (charsRemaining <= 20) {
        circle.style.stroke = '#f59e0b'; // Yellow
        counterEl.style.color = '#f59e0b';
        document.getElementById('send-tweet-btn').disabled = false;
    } else {
        circle.style.stroke = '#00f0ff'; // Cyan
        counterEl.style.color = 'var(--text-muted)';
        document.getElementById('send-tweet-btn').disabled = false;
    }
}

/**
 * Calculates length of tweet matching Twitter's URL count rule (every URL is exactly 23 chars)
 */
function getTwitterLength(text) {
    const urlRegex = /https?:\/\/[^\s]+/g;
    const matches = text.match(urlRegex) || [];
    
    // Replace all URLs with a temporary 23-character string to calculate length accurately
    let textWithFixedUrls = text.replace(urlRegex, '12345678901234567890123');
    return textWithFixedUrls.length;
}

function submitTweet() {
    const text = document.getElementById('tweet-textarea').value;
    const tweetLen = getTwitterLength(text);

    if (tweetLen > 280) {
        showToast('Tweet is too long! Please trim your text.', 'error');
        return;
    }

    // URL encode character text
    const encodedText = encodeURIComponent(text);
    const twitterUrl = `https://twitter.com/intent/tweet?text=${encodedText}`;

    // Open share intent window
    window.open(twitterUrl, '_blank', 'width=550,height=420,menubar=no,toolbar=no,scrollbars=yes');
    
    closeTweetModal();
    showToast('Redirected to Twitter to publish your update!', 'success');
}

// ==========================================================================
// Toast Notifications Utilities
// ==========================================================================
function showToast(message, type = 'info') {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className = `toast toast-${type}`;

    let iconClass = 'fa-info-circle toast-icon-info';
    if (type === 'success') iconClass = 'fa-check-circle toast-icon-success';
    else if (type === 'error') iconClass = 'fa-exclamation-circle toast-icon-error';

    toast.innerHTML = `
        <i class="fa-solid ${iconClass}"></i>
        <span>${message}</span>
    `;

    container.appendChild(toast);

    // Animate fade-in
    setTimeout(() => {
        toast.classList.add('active');
    }, 50);

    // Automatic fade-out and destruction
    setTimeout(() => {
        toast.classList.remove('active');
        // Wait for CSS slide transition to complete before removing DOM element
        setTimeout(() => {
            toast.remove();
        }, 300);
    }, 4000);
}
