/**
 * debtors.js — Debtors management page.
 *
 * Parts:
 *  1. Main Render & Display  — renderDebtors(), builds debtor cards with
 *                                status badges (unpaid / paid), auto-cleanup
 *                                of paid debts older than 7 days.
 *  2. CSS Styles              — CSS-in-JS injection (dark-mode aware).
 *  3. Event Listeners         — product-selection autocomplete for adding debts.
 *  3.5 Custom Confirm Modal   — styled confirmation dialog (dark-mode aware).
 *  4. Add Debtor              — multi-product debtor creation flow.
 *                                Applies debt surcharge from storeSettings.
 *  5. Mark as Paid & Delete   — toggle paid status, delete individual debtors,
 *                                clear all paid debtors.
 *
 * Summary Cards (6 cards):
 *   💰 Total Outstanding      — sum of all unpaid debts
 *   ✅ Total Collected         — sum of all paid debts (money received)
 *   📈 Collection Rate         — % of total loaned that has been paid back
 *   ⚡ Surcharge Collected     — surcharge from paid debts only (actually received)
 *   ⏳ Surcharge Pending       — surcharge still owed on unpaid debts
 *   🏆 Highest Unpaid Debt     — single largest outstanding balance
 *
 * NOTE: All summary metrics are computed from data already in the database.
 *       No additional DB columns or API changes are required.
 *
 * Dependencies: database.js (DB), dialog-system.js (DialogSystem)
 */


// =============================================================================
//  PART 1: MAIN RENDER & DISPLAY
// =============================================================================


/** Entry point — auto-cleanup old paid debts, then render the debtor list. */

window.renderDebtors = async function() {
  const content = document.getElementById('debtorsContent');

  content.innerHTML = `
    <div style="text-align: center; padding: 40px;">
      <div style="font-size: 48px; animation: spin 1s linear infinite;">⏳</div>
      <p style="color: #666; margin-top: 10px;">Loading debtors...</p>
    </div>
    <style>
      @keyframes spin {
        from { transform: rotate(0deg); }
        to   { transform: rotate(360deg); }
      }
    </style>
  `;

  try {
    // Auto-cleanup paid debts older than 7 days
    await DB.autoCleanupPaidDebtors();

    const debtors = await DB.getDebtors();

    if (!Array.isArray(debtors)) {
      throw new Error('Debtors data is not available');
    }

    const unpaidDebtors = debtors.filter(d => !d.paid);
    const paidDebtors   = debtors.filter(d =>  d.paid);

    // Populate datalist for debtor names (for add debtor form)
    setTimeout(() => {
      const datalist = document.getElementById('debtorNameList');
      if (datalist) {
        datalist.innerHTML = unpaidDebtors
          .map(d => `<option value="${d.name}"></option>`)
          .join('');
      }
    }, 0);

    // ── Metric calculations (all from existing DB data — no schema changes) ──
    let totalOutstanding = 0;
    unpaidDebtors.forEach(d => { totalOutstanding += parseFloat(d.total_debt || 0); });

    let totalCollected = 0;
    paidDebtors.forEach(d => { totalCollected += parseFloat(d.total_debt || 0); });

    let surchargeCollected = 0;
    paidDebtors.forEach(d => { surchargeCollected += parseFloat(d.surcharge_amount || 0); });

    let surchargePending = 0;
    unpaidDebtors.forEach(d => { surchargePending += parseFloat(d.surcharge_amount || 0); });

    const highestDebt = unpaidDebtors.length > 0
      ? Math.max(...unpaidDebtors.map(d => parseFloat(d.total_debt || 0)))
      : 0;

    const totalEverLoaned = totalOutstanding + totalCollected;
    const collectionRate  = totalEverLoaned > 0
      ? Math.round((totalCollected / totalEverLoaned) * 100)
      : 0;

    // ── Build page HTML ───────────────────────────────────────────────────────
    let html = `
      <!-- ══════════════════════════════════════════════════════════════════ -->
      <!--  6-CARD SUMMARY ROW                                               -->
      <!-- ══════════════════════════════════════════════════════════════════ -->
      <div class="debtors-summary-cards">

        <!-- 1 · Total Outstanding -->
        <div class="summary-card debt-card-red">
          <div class="card-icon">💰</div>
          <div class="card-content">
            <div class="card-label">TOTAL OUTSTANDING</div>
            <div class="card-value">₱${totalOutstanding.toFixed(2)}</div>
            <div class="card-sub">${unpaidDebtors.length} unpaid debtor${unpaidDebtors.length !== 1 ? 's' : ''}</div>
          </div>
        </div>

        <!-- 2 · Total Collected -->
        <div class="summary-card debt-card-green">
          <div class="card-icon">✅</div>
          <div class="card-content">
            <div class="card-label">TOTAL COLLECTED</div>
            <div class="card-value">₱${totalCollected.toFixed(2)}</div>
            <div class="card-sub">${paidDebtors.length} paid debtor${paidDebtors.length !== 1 ? 's' : ''}</div>
          </div>
        </div>

        <!-- 3 · Collection Rate -->
        <div class="summary-card debt-card-blue">
          <div class="card-icon">📈</div>
          <div class="card-content">
            <div class="card-label">COLLECTION RATE</div>
            <div class="card-value">${collectionRate}%</div>
            <div class="card-sub">of total amount loaned</div>
          </div>
        </div>

        <!-- 4 · Surcharge Collected -->
        <div class="summary-card debt-card-amber">
          <div class="card-icon">⚡</div>
          <div class="card-content">
            <div class="card-label">SURCHARGE COLLECTED</div>
            <div class="card-value">₱${surchargeCollected.toFixed(2)}</div>
            <div class="card-sub">from paid debts</div>
          </div>
        </div>

        <!-- 5 · Surcharge Pending -->
        <div class="summary-card debt-card-orange">
          <div class="card-icon">⏳</div>
          <div class="card-content">
            <div class="card-label">SURCHARGE PENDING</div>
            <div class="card-value">₱${surchargePending.toFixed(2)}</div>
            <div class="card-sub">from unpaid debts</div>
          </div>
        </div>

        <!-- 6 · Highest Unpaid Debt -->
        <div class="summary-card debt-card-purple">
          <div class="card-icon">🏆</div>
          <div class="card-content">
            <div class="card-label">HIGHEST UNPAID DEBT</div>
            <div class="card-value">${highestDebt > 0 ? '₱' + highestDebt.toFixed(2) : '—'}</div>
            <div class="card-sub">${highestDebt > 0 ? 'single largest balance' : 'no unpaid debts'}</div>
          </div>
        </div>

      </div>

      <!-- Add New Debtor Section -->
      <div class="add-debtor-section">
        <h3 class="section-header">➕ Add New Debtor</h3>
        <div class="add-debtor-form">
          <div class="input-with-icon">
            <span class="input-icon">👤</span>
            <input type="text" id="debtorCustomerName" placeholder="Customer Name" class="modern-input">
          </div>
          <div class="input-with-icon">
            <span class="input-icon">📱</span>
            <input type="text" id="debtorContact" placeholder="Contact (Optional)" class="modern-input">
          </div>
          <button class="modern-btn btn-primary" id="btnShowProductSelector">
            <span class="btn-icon">🛒</span>
            <span>Select Products to Loan</span>
          </button>
        </div>

        <!-- Product Selector (Hidden by default) -->
        <div id="productSelector" class="product-selector-panel" style="display: none;">
          <div class="selector-header">
            <h4>📦 Select Products</h4>
            <button class="btn-close" id="btnCancelDebtor">✕</button>
          </div>

          <div class="product-search-container">
            <span class="search-icon">🔍</span>
            <input type="text" id="productSearchInput" placeholder="Search products..." class="search-input">
            <button class="btn-clear-search" id="btnClearSearch" style="display: none;">✕</button>
          </div>

          <div id="productList" class="product-grid"></div>

          <div class="loan-summary-panel">
            <div class="loan-total-display">
              <span class="total-label">Total Loan Amount:</span>
              <span class="total-amount">₱<span id="loanTotal">0.00</span></span>
            </div>
            <div class="action-buttons">
              <button class="modern-btn btn-success" id="btnAddDebtor">
                <span class="btn-icon">✓</span>
                <span>Add Debtor</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Unpaid Debts Section -->
      <div class="debts-section">
        <h3 class="section-header unpaid-header">📋 Unpaid Debts</h3>
        ${renderDebtorsCards(unpaidDebtors, false)}
      </div>

      <!-- Paid Debts Section -->
      <div class="debts-section">
        <div class="paid-header-row">
          <h3 class="section-header paid-header">✅ Paid Debts</h3>
          ${paidDebtors.length > 0 ? `
            <button class="modern-btn btn-clear-paid" id="btnClearAllPaid">
              <span class="btn-icon">🧹</span>
              <span>Clear All Paid</span>
            </button>
          ` : ''}
        </div>
        ${paidDebtors.length > 0
          ? `<p class="auto-delete-notice">⏱️ Paid debts are automatically deleted after 7 days</p>`
          : ''}
        ${renderDebtorsCards(paidDebtors, true)}
      </div>
    `;

    content.innerHTML = html + getDebtorStyles();
    setupDebtorEventListeners();

  } catch (error) {
    console.error('❌ Error rendering debtors:', error);
    content.innerHTML = `
      <div style="text-align: center; padding: 40px; color: #DC2626;">
        <h2>⚠️ Error Loading Debtors</h2>
        <p>${error.message || 'An unexpected error occurred'}</p>
        <button onclick="renderDebtors()"
          style="margin-top: 20px; padding: 12px 24px; background: #87B382;
                 color: white; border: none; border-radius: 12px; cursor: pointer; font-weight: 700;">
          Retry
        </button>
      </div>
    `;
  }
};

// ─────────────────────────────────────────────────────────────────────────────


function renderDebtorsCards(debtors, isPaid) {
  if (debtors.length === 0) {
    return `<p class="no-data">${isPaid ? '🎉 No paid debts yet' : '📭 No unpaid debts'}</p>`;
  }

  let html = '<div class="debtors-grid">';

  debtors.forEach(debtor => {
    const date = new Date(debtor.date_borrowed || debtor.date);
    const formattedDate = date.toLocaleDateString('en-PH', {
      year: 'numeric', month: 'short', day: 'numeric'
    });
    const formattedTime = date.toLocaleTimeString('en-PH', {
      hour: '2-digit', minute: '2-digit', hour12: true
    });

    let itemsList = 'N/A';
    try {
      const items = debtor.items || [];
      if (items.length > 0) {
        itemsList = items.map(item => {
          const prodName = item.product_name || item.name || 'Unknown Product';
          return `${prodName} (×${item.quantity || 0})`;
        }).join(', ');
      }
    } catch (e) {
      console.error('Error parsing debtor items:', e);
    }

    const totalDebt     = parseFloat(debtor.total_debt     || 0);
    const originalTotal = parseFloat(debtor.original_total || 0);
    const surchargeAmt  = parseFloat(debtor.surcharge_amount || 0);
    const surchargeP    = parseFloat(debtor.surcharge_percent || 0);
    const hasSurcharge  = surchargeP > 0 && originalTotal > 0 && surchargeAmt > 0;

    const customerName = debtor.name    || 'Unknown';
    const contact      = debtor.contact || '';

    html += `
      <div class="debtor-card ${isPaid ? 'paid' : 'unpaid'}">
        <div class="debtor-header">
          <div class="debtor-name">${customerName}</div>
          <span class="status-badge ${isPaid ? 'badge-paid' : 'badge-unpaid'}">
            ${isPaid ? '✓ PAID' : '⚠ UNPAID'}
          </span>
        </div>

        <div class="debtor-details">
          <div class="detail-row">
            <span class="detail-label">📅 Date:</span>
            <span class="detail-value">${formattedDate}</span>
          </div>
          <div class="detail-row">
            <span class="detail-label">🕐 Time:</span>
            <span class="detail-value">${formattedTime}</span>
          </div>
          ${contact ? `
          <div class="detail-row">
            <span class="detail-label">📱 Contact:</span>
            <span class="detail-value">${contact}</span>
          </div>` : ''}
        </div>

        <div class="debtor-items">
          <div class="items-label">📦 Items Loaned</div>
          <div class="items-list">${itemsList}</div>
        </div>

        ${hasSurcharge ? `
          <div class="debtor-amount-breakdown ${isPaid ? 'amount-paid' : 'amount-unpaid'}">
            <div class="breakdown-row subtotal-row">
              <span class="breakdown-label">Subtotal</span>
              <span class="breakdown-value">₱${originalTotal.toFixed(2)}</span>
            </div>
            <div class="breakdown-row surcharge-row">
              <span class="breakdown-label">Surcharge (${surchargeP}%)</span>
              <span class="breakdown-value surcharge-value">+₱${surchargeAmt.toFixed(2)}</span>
            </div>
            <div class="breakdown-divider"></div>
            <div class="breakdown-row total-row">
              <span class="breakdown-label total-label-text">Total</span>
              <span class="breakdown-value total-value">₱${totalDebt.toFixed(2)}</span>
            </div>
          </div>
          ${!isPaid ? `
            <div class="surcharge-note">
              ⚠️ <strong>+₱${surchargeAmt.toFixed(2)}</strong> surcharge was added to the original ₱${originalTotal.toFixed(2)}
            </div>
          ` : ''}
        ` : `
          <div class="debtor-amount ${isPaid ? 'amount-paid' : 'amount-unpaid'}">
            ₱${totalDebt.toFixed(2)}
          </div>
        `}

        ${isPaid ? `
          <div class="paid-info">
            ✓ Paid on ${debtor.date_paid
              ? new Date(debtor.date_paid).toLocaleDateString('en-PH', {
                  month: 'short', day: 'numeric',
                  hour: '2-digit', minute: '2-digit'
                })
              : 'N/A'}
          </div>
          ${debtor.date_paid ? (() => {
            const paidDate   = new Date(debtor.date_paid);
            const deleteDate = new Date(paidDate.getTime() + 7 * 24 * 60 * 60 * 1000);
            const daysLeft   = Math.max(0, Math.ceil((deleteDate - new Date()) / (1000 * 60 * 60 * 24)));
            return `<div class="auto-delete-countdown">
              ${daysLeft > 0
                ? `🗑️ Auto-deletes in ${daysLeft} day${daysLeft !== 1 ? 's' : ''}`
                : '🗑️ Will be deleted soon'}
            </div>`;
          })() : ''}
        ` : `
          <div class="debtor-actions">
            <button class="action-btn btn-mark-paid" data-debtor-id="${debtor.id}">
              <span>💰</span> Mark as Paid
            </button>
            <button class="action-btn btn-delete-debtor" data-debtor-id="${debtor.id}">
              <span>🗑️</span> Delete
            </button>
          </div>
        `}
      </div>
    `;
  });

  html += '</div>';
  return html;
}

// =============================================================================
//  PART 2: CSS STYLES
// =============================================================================

function getDebtorStyles() {
  const isDarkMode = document.body.classList.contains('dark-mode');
  return `
    <style>
      /* ══════════════════════════════════════════════════════════
         SUMMARY CARDS — 3-column grid, 6 cards total
      ══════════════════════════════════════════════════════════ */
      .debtors-summary-cards {
        display: grid;
        grid-template-columns: repeat(3, 1fr);
        gap: 16px;
        margin-bottom: 40px;
      }
      @media (max-width: 900px) { .debtors-summary-cards { grid-template-columns: repeat(2, 1fr); } }
      @media (max-width: 560px) { .debtors-summary-cards { grid-template-columns: 1fr; } }

      .summary-card {
        display: flex;
        align-items: center;
        padding: 22px 20px;
        border-radius: 18px;
        box-shadow: 0 4px 15px rgba(0,0,0,0.08);
        transition: all 0.3s ease;
      }
      .summary-card:hover {
        transform: translateY(-4px);
        box-shadow: 0 8px 25px rgba(0,0,0,0.13);
      }
      .card-icon { font-size: 2.2rem; margin-right: 16px; flex-shrink: 0; }
      .card-content { flex: 1; min-width: 0; }
      .card-label {
        font-size: 0.68rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.8px;
        opacity: 0.75;
        margin-bottom: 5px;
      }
      .card-value { font-size: 1.6rem; font-weight: 800; line-height: 1.1; }
      .card-sub   { font-size: 0.72rem; font-weight: 600; opacity: 0.65; margin-top: 3px; }

      /* ── Red — Outstanding ── */
      .debt-card-red {
        background: linear-gradient(135deg, #FEE2E2 0%, #FECACA 100%);
        border-left: 5px solid #DC2626;
      }
      .debt-card-red .card-label,
      .debt-card-red .card-sub  { color: #7f1d1d; }
      .debt-card-red .card-value { color: #DC2626; }
      body.dark-mode .debt-card-red {
        background: linear-gradient(135deg, #4a2c2c 0%, #5c3535 100%);
        border-left-color: #f87171;
      }
      body.dark-mode .debt-card-red .card-label,
      body.dark-mode .debt-card-red .card-sub  { color: #fca5a5; }
      body.dark-mode .debt-card-red .card-value { color: #fca5a5; }

      /* ── Green — Collected ── */
      .debt-card-green {
        background: linear-gradient(135deg, #D1FAE5 0%, #A7F3D0 100%);
        border-left: 5px solid #10B981;
      }
      .debt-card-green .card-label,
      .debt-card-green .card-sub  { color: #064e3b; }
      .debt-card-green .card-value { color: #059669; }
      body.dark-mode .debt-card-green {
        background: linear-gradient(135deg, #1e3a2f 0%, #264536 100%);
        border-left-color: #34d399;
      }
      body.dark-mode .debt-card-green .card-label,
      body.dark-mode .debt-card-green .card-sub  { color: #6ee7b7; }
      body.dark-mode .debt-card-green .card-value { color: #6ee7b7; }

      /* ── Blue — Collection Rate ── */
      .debt-card-blue {
        background: linear-gradient(135deg, #DBEAFE 0%, #BFDBFE 100%);
        border-left: 5px solid #3B82F6;
      }
      .debt-card-blue .card-label,
      .debt-card-blue .card-sub  { color: #1e3a5f; }
      .debt-card-blue .card-value { color: #1D4ED8; }
      body.dark-mode .debt-card-blue {
        background: linear-gradient(135deg, #1e2f4a 0%, #243a58 100%);
        border-left-color: #60a5fa;
      }
      body.dark-mode .debt-card-blue .card-label,
      body.dark-mode .debt-card-blue .card-sub  { color: #93c5fd; }
      body.dark-mode .debt-card-blue .card-value { color: #93c5fd; }

      /* ── Amber — Surcharge Collected ── */
      .debt-card-amber {
        background: linear-gradient(135deg, #FEF3C7 0%, #FDE68A 100%);
        border-left: 5px solid #F59E0B;
      }
      .debt-card-amber .card-label,
      .debt-card-amber .card-sub  { color: #78350f; }
      .debt-card-amber .card-value { color: #B45309; }
      body.dark-mode .debt-card-amber {
        background: linear-gradient(135deg, #4a4528 0%, #5c5530 100%);
        border-left-color: #fbbf24;
      }
      body.dark-mode .debt-card-amber .card-label,
      body.dark-mode .debt-card-amber .card-sub  { color: #fcd34d; }
      body.dark-mode .debt-card-amber .card-value { color: #fcd34d; }

      /* ── Orange — Surcharge Pending ── */
      .debt-card-orange {
        background: linear-gradient(135deg, #FFEDD5 0%, #FED7AA 100%);
        border-left: 5px solid #F97316;
      }
      .debt-card-orange .card-label,
      .debt-card-orange .card-sub  { color: #7c2d12; }
      .debt-card-orange .card-value { color: #C2410C; }
      body.dark-mode .debt-card-orange {
        background: linear-gradient(135deg, #3d2010 0%, #4f2a14 100%);
        border-left-color: #fb923c;
      }
      body.dark-mode .debt-card-orange .card-label,
      body.dark-mode .debt-card-orange .card-sub  { color: #fdba74; }
      body.dark-mode .debt-card-orange .card-value { color: #fdba74; }

      /* ── Purple — Highest Debt ── */
      .debt-card-purple {
        background: linear-gradient(135deg, #EDE9FE 0%, #DDD6FE 100%);
        border-left: 5px solid #7C3AED;
      }
      .debt-card-purple .card-label,
      .debt-card-purple .card-sub  { color: #3b0764; }
      .debt-card-purple .card-value { color: #5B21B6; }
      body.dark-mode .debt-card-purple {
        background: linear-gradient(135deg, #2d1f4a 0%, #39255c 100%);
        border-left-color: #a78bfa;
      }
      body.dark-mode .debt-card-purple .card-label,
      body.dark-mode .debt-card-purple .card-sub  { color: #c4b5fd; }
      body.dark-mode .debt-card-purple .card-value { color: #c4b5fd; }

      /* ══════════════════════════════════════════════════════════
         PAID HEADER ROW
      ══════════════════════════════════════════════════════════ */
      .paid-header-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .paid-header-row .section-header { margin-bottom: 0; }

      .btn-clear-paid {
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 8px 18px;
        background: ${isDarkMode
          ? 'linear-gradient(135deg, #4a2c2c, #3a2020)'
          : 'linear-gradient(135deg, #FEE2E2, #FECACA)'};
        color: ${isDarkMode ? '#f87171' : '#DC2626'};
        border: 1px solid ${isDarkMode ? 'rgba(248,113,113,0.3)' : '#fca5a5'};
        border-radius: 12px;
        font-weight: 700;
        font-size: 13px;
        cursor: pointer;
        transition: all 0.3s ease;
        font-family: 'Quicksand', sans-serif;
      }
      .btn-clear-paid:hover {
        background: ${isDarkMode
          ? 'linear-gradient(135deg, #5a2e2e, #4a2222)'
          : 'linear-gradient(135deg, #FECACA, #FCA5A5)'};
        color: ${isDarkMode ? '#fca5a5' : '#B91C1C'};
        transform: translateY(-2px);
        box-shadow: 0 4px 12px rgba(220, 38, 38, 0.2);
      }
      .btn-clear-paid .btn-icon { font-size: 15px; }

      .auto-delete-notice {
        font-size: 12px;
        color: ${isDarkMode ? '#9CA3AF' : '#6B7280'};
        margin: 4px 0 12px 0;
        padding: 6px 12px;
        background: ${isDarkMode ? 'rgba(75, 85, 99, 0.3)' : 'rgba(243, 244, 246, 0.8)'};
        border-radius: 8px;
        border-left: 3px solid ${isDarkMode ? '#6B7280' : '#9CA3AF'};
        font-style: italic;
      }

      /* ══════════════════════════════════════════════════════════
         ADD DEBTOR SECTION
      ══════════════════════════════════════════════════════════ */
      .add-debtor-section {
        background: white;
        padding: 30px;
        border-radius: 20px;
        box-shadow: 0 4px 15px rgba(0,0,0,0.05);
        margin-bottom: 40px;
        border: 1px solid rgba(0,0,0,0.05);
      }
      body.dark-mode .add-debtor-section {
        background: #2d3748;
        border-color: rgba(255,255,255,0.05);
        box-shadow: 0 4px 15px rgba(0,0,0,0.2);
      }

      .section-header {
        font-size: 1.3rem;
        font-weight: 700;
        color: #5D534A;
        margin-bottom: 20px;
        display: flex;
        align-items: center;
        gap: 10px;
      }
      body.dark-mode .section-header { color: #f7fafc; }

      .add-debtor-form { display: flex; gap: 15px; flex-wrap: wrap; }

      .input-with-icon { position: relative; flex: 1; min-width: 200px; }
      .input-icon {
        position: absolute;
        left: 15px;
        top: 50%;
        transform: translateY(-50%);
        font-size: 1.2rem;
      }
      .modern-input {
        width: 100%;
        padding: 15px 15px 15px 45px;
        border: 2px solid #E5E7EB;
        border-radius: 12px;
        font-size: 1rem;
        font-family: 'Quicksand', sans-serif;
        transition: all 0.3s ease;
        background: white;
        color: #374151;
        box-sizing: border-box;
      }
      body.dark-mode .modern-input {
        background: #1a202c;
        border-color: #4a5568;
        color: #e2e8f0;
      }
      .modern-input::placeholder { color: #9ca3af; }
      body.dark-mode .modern-input::placeholder { color: #718096; }
      .modern-input:focus {
        outline: none;
        border-color: #87B382;
        box-shadow: 0 0 0 3px rgba(135, 179, 130, 0.1);
      }
      body.dark-mode .modern-input:focus {
        border-color: #68d391;
        box-shadow: 0 0 0 3px rgba(104, 211, 145, 0.15);
      }

      .modern-btn {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        padding: 15px 25px;
        border: none;
        border-radius: 12px;
        font-size: 1rem;
        font-weight: 700;
        font-family: 'Quicksand', sans-serif;
        cursor: pointer;
        transition: all 0.3s ease;
        box-shadow: 0 4px 6px rgba(0,0,0,0.1);
      }
      .modern-btn:hover  { transform: translateY(-2px); box-shadow: 0 6px 12px rgba(0,0,0,0.15); }
      .modern-btn:active { transform: translateY(0); }
      .btn-primary { background: linear-gradient(135deg, #87B382 0%, #689962 100%); color: white; }
      .btn-success { background: linear-gradient(135deg, #10B981 0%, #059669 100%); color: white; }
      .btn-icon    { font-size: 1.2rem; }

      /* ══════════════════════════════════════════════════════════
         PRODUCT SELECTOR PANEL
      ══════════════════════════════════════════════════════════ */
      .product-selector-panel {
        margin-top: 25px;
        padding: 25px;
        background: #F9FAFB;
        border-radius: 15px;
        border: 2px dashed #D1D5DB;
      }
      body.dark-mode .product-selector-panel {
        background: #1a202c;
        border-color: #4a5568;
      }
      .selector-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 20px;
      }
      .selector-header h4 { font-size: 1.1rem; color: #5D534A; margin: 0; }
      body.dark-mode .selector-header h4 { color: #f7fafc; }

      .btn-close {
        background: #FEE2E2; color: #DC2626; border: none;
        width: 35px; height: 35px; border-radius: 50%;
        font-size: 1.2rem; cursor: pointer; transition: all 0.2s ease;
      }
      .btn-close:hover { background: #DC2626; color: white; transform: rotate(90deg); }
      body.dark-mode .btn-close { background: #4a2c2c; color: #f87171; }
      body.dark-mode .btn-close:hover { background: #dc2626; color: white; }

      .product-search-container { position: relative; margin-bottom: 20px; }
      .search-icon {
        position: absolute; left: 15px; top: 50%;
        transform: translateY(-50%); font-size: 1.2rem;
      }
      .search-input {
        width: 100%; padding: 12px 50px 12px 45px;
        border: 2px solid #E5E7EB; border-radius: 10px;
        font-size: 0.95rem; font-family: 'Quicksand', sans-serif;
        background: white; color: #374151; box-sizing: border-box;
      }
      body.dark-mode .search-input {
        background: #2d3748; border-color: #4a5568; color: #e2e8f0;
      }
      .search-input:focus { outline: none; border-color: #87B382; }
      body.dark-mode .search-input:focus { border-color: #68d391; }

      .btn-clear-search {
        position: absolute; right: 10px; top: 50%; transform: translateY(-50%);
        background: #FEE2E2; color: #DC2626; border: 1px solid #fca5a5;
        width: 30px; height: 30px; border-radius: 50%; cursor: pointer; font-size: 1rem;
      }
      .btn-clear-search:hover { background: #DC2626; color: white; }

      .product-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
        gap: 15px;
        max-height: 400px;
        overflow-y: auto;
        padding: 10px;
        margin-bottom: 20px;
      }
      .product-grid::-webkit-scrollbar { width: 8px; }
      .product-grid::-webkit-scrollbar-track { background: rgba(0,0,0,0.05); border-radius: 10px; }
      .product-grid::-webkit-scrollbar-thumb { background: #87B382; border-radius: 10px; }
      body.dark-mode .product-grid::-webkit-scrollbar-track { background: rgba(255,255,255,0.05); }

      .product-loan-item {
        background: white; padding: 15px; border-radius: 12px;
        display: flex; justify-content: space-between; align-items: center;
        box-shadow: 0 2px 8px rgba(0,0,0,0.05); transition: all 0.2s ease;
        border: 1px solid rgba(0,0,0,0.05);
      }
      body.dark-mode .product-loan-item {
        background: #2d3748; border-color: #4a5568;
        box-shadow: 0 2px 8px rgba(0,0,0,0.2);
      }
      .product-loan-item:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.1); transform: translateY(-2px); }
      body.dark-mode .product-loan-item:hover { box-shadow: 0 4px 12px rgba(0,0,0,0.3); }

      .product-loan-info { flex: 1; }
      .product-loan-info strong { display: block; color: #5D534A; font-size: 1rem; margin-bottom: 5px; }
      body.dark-mode .product-loan-info strong { color: #f7fafc; }

      .product-loan-price {
        display: inline-block; background: #D1FAE5; color: #059669;
        padding: 3px 10px; border-radius: 6px; font-size: 0.85rem;
        font-weight: 700; margin-right: 8px;
      }
      body.dark-mode .product-loan-price { background: #1e3a2f; color: #34d399; }

      .product-loan-stock { color: #6B7280; font-size: 0.85rem; }
      body.dark-mode .product-loan-stock { color: #a0aec0; }

      .product-loan-controls { display: flex; align-items: center; gap: 8px; }
      .btn-qty-small {
        background: #87B382; color: white; border: none;
        width: 35px; height: 35px; border-radius: 8px;
        font-size: 1.2rem; font-weight: 700; cursor: pointer; transition: all 0.2s ease;
      }
      .btn-qty-small:hover { background: #689962; transform: scale(1.1); }

      .qty-input-small {
        width: 60px; text-align: center; padding: 8px;
        border: 2px solid #E5E7EB; border-radius: 8px;
        font-size: 1rem; font-weight: 700; color: #5D534A; background: white;
      }
      body.dark-mode .qty-input-small {
        background: #1a202c; border-color: #4a5568; color: #f7fafc;
      }
      .no-products-found { text-align: center; padding: 40px; color: #9CA3AF; font-style: italic; }
      body.dark-mode .no-products-found { color: #718096; }

      /* ── Loan Summary Panel ── */
      .loan-summary-panel {
        background: white; padding: 20px; border-radius: 12px;
        margin-top: 20px; border: 1px solid rgba(0,0,0,0.05);
      }
      body.dark-mode .loan-summary-panel { background: #2d3748; border-color: #4a5568; }

      .loan-total-display {
        display: flex; justify-content: space-between; align-items: center;
        margin-bottom: 15px; padding-bottom: 15px; border-bottom: 2px solid #E5E7EB;
      }
      body.dark-mode .loan-total-display { border-bottom-color: #4a5568; }
      .total-label { font-weight: 600; color: #6B7280; font-size: 1rem; }
      body.dark-mode .total-label { color: #a0aec0; }
      .total-amount { font-size: 1.8rem; font-weight: 800; color: #DC2626; }
      body.dark-mode .total-amount { color: #f87171; }
      .action-buttons { display: flex; gap: 10px; }

      /* ══════════════════════════════════════════════════════════
         DEBTOR CARDS
      ══════════════════════════════════════════════════════════ */
      .debts-section { margin-bottom: 40px; }
      .unpaid-header { color: #DC2626; }
      body.dark-mode .unpaid-header { color: #f87171; }
      .paid-header { color: #059669; }
      body.dark-mode .paid-header { color: #34d399; }

      .debtors-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(380px, 1fr));
        gap: 20px;
      }
      .debtor-card {
        background: white; border-radius: 16px; padding: 20px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.06); transition: all 0.3s ease;
        position: relative; overflow: hidden;
        border: 1px solid rgba(0,0,0,0.05);
      }
      body.dark-mode .debtor-card {
        background: #2d3748; border-color: #4a5568;
        box-shadow: 0 4px 12px rgba(0,0,0,0.2);
      }
      .debtor-card::before {
        content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 6px;
      }
      .debtor-card.unpaid::before { background: linear-gradient(180deg, #DC2626 0%, #EF4444 100%); }
      .debtor-card.paid::before   { background: linear-gradient(180deg, #10B981 0%, #34D399 100%); }
      .debtor-card:hover { transform: translateY(-3px); box-shadow: 0 8px 20px rgba(0,0,0,0.1); }
      body.dark-mode .debtor-card:hover { box-shadow: 0 8px 20px rgba(0,0,0,0.3); }

      .debtor-header {
        display: flex; justify-content: space-between; align-items: start;
        margin-bottom: 15px; padding-bottom: 12px; border-bottom: 2px solid #F3F4F6;
      }
      body.dark-mode .debtor-header { border-bottom-color: #4a5568; }
      .debtor-name { font-size: 1.2rem; font-weight: 700; color: #5D534A; }
      body.dark-mode .debtor-name { color: #f7fafc; }

      .status-badge {
        padding: 6px 14px; border-radius: 20px;
        font-size: 0.75rem; font-weight: 700;
        text-transform: uppercase; letter-spacing: 0.5px;
      }
      .badge-unpaid { background: #FEE2E2; color: #DC2626; }
      body.dark-mode .badge-unpaid { background: #4a2c2c; color: #fca5a5; }
      .badge-paid   { background: #D1FAE5; color: #059669; }
      body.dark-mode .badge-paid   { background: #1e3a2f; color: #6ee7b7; }

      .debtor-details { margin-bottom: 15px; }
      .detail-row {
        display: flex; justify-content: space-between;
        margin-bottom: 8px; font-size: 0.9rem;
      }
      .detail-label { color: #6B7280; font-weight: 600; }
      body.dark-mode .detail-label { color: #a0aec0; }
      .detail-value { color: #5D534A; font-weight: 600; }
      body.dark-mode .detail-value { color: #e2e8f0; }

      .debtor-items {
        background: #F9FAFB; padding: 12px; border-radius: 10px;
        margin-bottom: 15px; border: 1px solid rgba(0,0,0,0.05);
      }
      body.dark-mode .debtor-items { background: #1a202c; border-color: #4a5568; }
      .items-label {
        font-size: 0.75rem; text-transform: uppercase; color: #6B7280;
        font-weight: 700; letter-spacing: 0.5px; margin-bottom: 6px;
      }
      body.dark-mode .items-label { color: #a0aec0; }
      .items-list { color: #5D534A; font-size: 0.9rem; line-height: 1.5; }
      body.dark-mode .items-list { color: #e2e8f0; }

      /* ── Plain amount (no surcharge) ── */
      .debtor-amount {
        font-size: 1.8rem; font-weight: 800; text-align: center;
        padding: 15px; border-radius: 10px; margin-bottom: 15px;
      }

      /* ── Surcharge breakdown ── */
      .debtor-amount-breakdown { padding: 14px 16px; border-radius: 10px; margin-bottom: 10px; }
      .breakdown-row {
        display: flex; justify-content: space-between; align-items: center;
        padding: 4px 0; font-size: 0.9rem;
      }
      .breakdown-label  { color: inherit; opacity: 0.75; font-weight: 600; }
      .breakdown-value  { font-weight: 700; }
      .surcharge-row .breakdown-label { opacity: 1; }
      .surcharge-value  { color: #F59E0B !important; }
      body.dark-mode .surcharge-value { color: #fbbf24 !important; }
      .breakdown-divider { border-top: 1px dashed currentColor; opacity: 0.25; margin: 6px 0; }
      .total-row        { padding-top: 4px; }
      .total-label-text { opacity: 1; font-weight: 800; font-size: 1rem; }
      .total-value      { font-size: 1.4rem; font-weight: 900; }

      /* Shared colour states */
      .amount-unpaid {
        background: linear-gradient(135deg, #FEE2E2 0%, #FECACA 100%); color: #DC2626;
      }
      body.dark-mode .amount-unpaid {
        background: linear-gradient(135deg, #4a2c2c 0%, #5c3535 100%); color: #fca5a5;
      }
      .amount-paid {
        background: linear-gradient(135deg, #D1FAE5 0%, #A7F3D0 100%); color: #059669;
      }
      body.dark-mode .amount-paid {
        background: linear-gradient(135deg, #1e3a2f 0%, #264536 100%); color: #6ee7b7;
      }

      /* ── Surcharge note badge ── */
      .surcharge-note {
        display: flex; align-items: center; gap: 6px; margin-bottom: 12px;
        padding: 10px 14px;
        background: linear-gradient(135deg, #FFF7ED, #FEF3C7);
        border: 1px solid #FCD34D; border-left: 4px solid #F59E0B;
        border-radius: 10px; font-size: 13px; color: #92400E;
        font-weight: 600; line-height: 1.5;
      }
      body.dark-mode .surcharge-note {
        background: linear-gradient(135deg, rgba(245,158,11,0.12), rgba(251,191,36,0.08));
        border-color: rgba(251,191,36,0.3); border-left-color: #F59E0B; color: #FCD34D;
      }
      .surcharge-note strong { color: #D97706; font-size: 14px; }
      body.dark-mode .surcharge-note strong { color: #FBBF24; }

      /* ── Debtor action buttons ── */
      .debtor-actions { display: flex; gap: 10px; }
      .action-btn {
        flex: 1; padding: 12px; border: none; border-radius: 10px;
        font-weight: 700; font-size: 0.9rem; cursor: pointer;
        transition: all 0.2s ease; display: flex; align-items: center;
        justify-content: center; gap: 6px;
      }
      .btn-mark-paid  { background: linear-gradient(135deg, #10B981 0%, #059669 100%); color: white; }
      .btn-mark-paid:hover  { transform: translateY(-2px); box-shadow: 0 4px 10px rgba(16,185,129,0.3); }
      .btn-delete-debtor { background: linear-gradient(135deg, #EF4444 0%, #DC2626 100%); color: white; }
      .btn-delete-debtor:hover { transform: translateY(-2px); box-shadow: 0 4px 10px rgba(239,68,68,0.3); }

      .paid-info {
        text-align: center; padding: 12px; background: #ECFDF5;
        border-radius: 10px; color: #059669; font-weight: 600; font-size: 0.9rem;
      }
      body.dark-mode .paid-info { background: #1e3a2f; color: #6ee7b7; }

      .auto-delete-countdown {
        text-align: center; padding: 8px; background: #FEF3C7;
        border-radius: 8px; color: #92400E; font-weight: 600;
        font-size: 0.8rem; margin-top: 6px;
      }
      body.dark-mode .auto-delete-countdown {
        background: rgba(146,64,14,0.2); color: #FCD34D;
      }

      .no-data {
        text-align: center; padding: 60px 20px;
        background: linear-gradient(135deg, #F9FAFB 0%, #F3F4F6 100%);
        border-radius: 16px; color: #9CA3AF; font-size: 1.1rem;
        font-weight: 600; border: 1px solid rgba(0,0,0,0.05);
      }
      body.dark-mode .no-data {
        background: linear-gradient(135deg, #2d3748 0%, #252d3d 100%);
        color: #718096; border-color: #4a5568;
      }

      /* ══════════════════════════════════════════════════════════
         RESPONSIVE
      ══════════════════════════════════════════════════════════ */
      @media (max-width: 768px) {
        .debtors-grid          { grid-template-columns: 1fr; }
        .product-grid          { grid-template-columns: 1fr; }
        .add-debtor-form       { flex-direction: column; }
        .input-with-icon       { min-width: 100%; }
        .debtor-actions        { flex-direction: column; }
      }
      @media (max-width: 480px) {
        .summary-card   { padding: 15px; }
        .card-icon      { font-size: 1.8rem; margin-right: 12px; }
        .card-value     { font-size: 1.3rem; }
        .add-debtor-section    { padding: 20px; }
        .product-selector-panel { padding: 15px; }
        .debtor-card    { padding: 15px; }
        .debtor-amount  { font-size: 1.5rem; padding: 12px; }
        .total-value    { font-size: 1.2rem; }
      }
    </style>
  `;
}

// =============================================================================
//  PART 3: EVENT LISTENERS & PRODUCT SELECTION
// =============================================================================

let selectedLoanProducts  = [];
let allAvailableProducts  = [];

function setupDebtorEventListeners() {
  const btnShowSelector = document.getElementById('btnShowProductSelector');
  if (btnShowSelector) btnShowSelector.addEventListener('click', showProductSelector);

  const btnAddDebtor = document.getElementById('btnAddDebtor');
  if (btnAddDebtor) btnAddDebtor.addEventListener('click', addDebtor);

  const btnCancelDebtor = document.getElementById('btnCancelDebtor');
  if (btnCancelDebtor) {
    btnCancelDebtor.addEventListener('click', () => {
      document.getElementById('productSelector').style.display = 'none';
      document.getElementById('debtorCustomerName').value = '';
      document.getElementById('debtorContact').value = '';
      selectedLoanProducts = [];
      updateLoanTotal();
    });
  }

  const productSearchInput = document.getElementById('productSearchInput');
  if (productSearchInput) {
    productSearchInput.addEventListener('input', filterProducts);
    productSearchInput.addEventListener('keyup', (e) => {
      const btnClear = document.getElementById('btnClearSearch');
      if (btnClear) btnClear.style.display = e.target.value.trim() ? 'block' : 'none';
    });
  }

  const btnClearSearch = document.getElementById('btnClearSearch');
  if (btnClearSearch) btnClearSearch.addEventListener('click', clearProductSearch);

  document.querySelectorAll('.btn-mark-paid').forEach(btn => {
    btn.addEventListener('click', function() {
      markAsPaid(parseInt(this.getAttribute('data-debtor-id')));
    });
  });

  document.querySelectorAll('.btn-delete-debtor').forEach(btn => {
    btn.addEventListener('click', function() {
      deleteDebtor(parseInt(this.getAttribute('data-debtor-id')));
    });
  });

  const btnClearAllPaid = document.getElementById('btnClearAllPaid');
  if (btnClearAllPaid) btnClearAllPaid.addEventListener('click', clearAllPaidDebtors);
}

async function showProductSelector() {
  const customerName = document.getElementById('debtorCustomerName').value.trim();
  if (!customerName) {
    alert('⚠️ Please enter customer name first!');
    document.getElementById('debtorCustomerName').focus();
    return;
  }

  try {
    const allProducts = await DB.getProducts();
    const products    = allProducts.filter(p => parseFloat(p.quantity || 0) > 0);

    if (products.length === 0) {
      alert('⚠️ No products available in inventory!');
      return;
    }

    allAvailableProducts = products;
    selectedLoanProducts = [];
    renderProductList(products);

    document.getElementById('productSelector').style.display = 'block';
    document.getElementById('productSearchInput').value = '';
    const btnClear = document.getElementById('btnClearSearch');
    if (btnClear) btnClear.style.display = 'none';
    updateLoanTotal();

    setTimeout(() => document.getElementById('productSearchInput').focus(), 100);
  } catch (error) {
    console.error('Error loading products:', error);
    alert('❌ Failed to load products. Please try again.');
  }
}

function renderProductList(products) {
  const productList = document.getElementById('productList');
  let html = '';

  if (products.length === 0) {
    html = '<div class="no-products-found">No products found. Try a different search.</div>';
  } else {
    products.forEach(product => {
      const currentQty = selectedLoanProducts.find(p => p.id === product.id)?.quantity || 0;
      const price = parseFloat(product.price || 0);
      const stock = parseFloat(product.quantity || 0);

      html += `
        <div class="product-loan-item" data-product-name="${product.name.toLowerCase()}">
          <div class="product-loan-info">
            <strong>${product.name}</strong>
            <div>
              <span class="product-loan-price">₱${price.toFixed(2)}</span>
              <span class="product-loan-stock">${stock} available</span>
            </div>
          </div>
          <div class="product-loan-controls">
            <button class="btn-qty-small" onclick="decrementLoanQty(${product.id})">−</button>
            <input type="number"
                   id="loanQty_${product.id}"
                   value="${currentQty}"
                   min="0"
                   max="${stock}"
                   class="qty-input-small"
                   onchange="updateLoanQty(${product.id}, this.value)">
            <button class="btn-qty-small" onclick="incrementLoanQty(${product.id}, ${stock})">+</button>
          </div>
        </div>
      `;
    });
  }
  productList.innerHTML = html;
}

function filterProducts() {
  const searchTerm = document.getElementById('productSearchInput').value.toLowerCase().trim();
  renderProductList(searchTerm
    ? allAvailableProducts.filter(p => p.name.toLowerCase().includes(searchTerm))
    : allAvailableProducts
  );
}

function clearProductSearch() {
  document.getElementById('productSearchInput').value = '';
  const btnClear = document.getElementById('btnClearSearch');
  if (btnClear) btnClear.style.display = 'none';
  renderProductList(allAvailableProducts);
  document.getElementById('productSearchInput').focus();
}

window.incrementLoanQty = function(productId, maxQty) {
  const input = document.getElementById(`loanQty_${productId}`);
  let currentQty = parseInt(input.value) || 0;
  if (currentQty < maxQty) {
    input.value = currentQty + 1;
    updateLoanQty(productId, input.value);
  } else {
    alert('⚠️ Cannot exceed available stock!');
  }
};

window.decrementLoanQty = function(productId) {
  const input = document.getElementById(`loanQty_${productId}`);
  let currentQty = parseInt(input.value) || 0;
  if (currentQty > 0) {
    input.value = currentQty - 1;
    updateLoanQty(productId, input.value);
  }
};

window.updateLoanQty = function(productId, qty) {
  const quantity = parseInt(qty) || 0;
  const product  = allAvailableProducts.find(p => p.id === productId);
  if (!product) return;

  const stock = parseFloat(product.quantity || 0);
  if (quantity > stock) {
    alert('⚠️ Cannot exceed available stock!');
    document.getElementById(`loanQty_${productId}`).value = stock;
    return;
  }

  const existingIndex = selectedLoanProducts.findIndex(p => p.id === productId);
  if (quantity > 0) {
    const loanItem = {
      id: product.id, product_id: product.id, name: product.name,
      price: parseFloat(product.price || 0), cost: parseFloat(product.cost || 0), quantity
    };
    if (existingIndex >= 0) {
      selectedLoanProducts[existingIndex] = { ...selectedLoanProducts[existingIndex], quantity };
    } else {
      selectedLoanProducts.push(loanItem);
    }
  } else {
    if (existingIndex >= 0) selectedLoanProducts.splice(existingIndex, 1);
  }
  updateLoanTotal();
};

function updateLoanTotal() {
  let total = 0;
  selectedLoanProducts.forEach(p => { total += p.price * p.quantity; });
  const el = document.getElementById('loanTotal');
  if (el) el.textContent = total.toFixed(2);
}

// =============================================================================
//  PART 3.5: CUSTOM CONFIRMATION MODAL
// =============================================================================

window.customConfirm = function(message, title = 'Confirm Action', options = {}) {
  return new Promise((resolve) => {
    const isDarkMode = document.body.classList.contains('dark-mode');
    const overlay    = document.createElement('div');
    overlay.className = 'custom-confirm-overlay';

    const lines       = message.split('\n\n');
    const mainMessage = lines[0] || message;
    const details     = lines.slice(1).join('\n\n');

    overlay.innerHTML = `
      <div class="custom-confirm-modal">
        <div class="confirm-header">
          <span class="confirm-icon">${options.icon || '❓'}</span>
          <h3 class="confirm-title">${title}</h3>
        </div>
        <div class="confirm-body">
          <p class="confirm-main-message">${mainMessage.replace(/\n/g, '<br>')}</p>
          ${details ? `<div class="confirm-details">${details.replace(/\n/g, '<br>')}</div>` : ''}
        </div>
        <div class="confirm-actions">
          ${options.cancelText !== '' ? `
          <button class="confirm-btn confirm-btn-cancel" id="confirmCancel">
            <span class="btn-icon">✕</span>
            <span>${options.cancelText || 'Cancel'}</span>
          </button>` : ''}
          <button class="confirm-btn confirm-btn-ok" id="confirmOk">
            <span class="btn-icon">✓</span>
            <span>${options.okText || 'OK'}</span>
          </button>
        </div>
      </div>
      <style>
        .custom-confirm-overlay {
          position: fixed; top:0; left:0; right:0; bottom:0;
          background: ${isDarkMode ? 'rgba(0,0,0,0.8)' : 'rgba(0,0,0,0.6)'};
          backdrop-filter: blur(8px);
          display: flex; align-items: center; justify-content: center;
          z-index: 10000; animation: confirmFadeIn 0.25s ease-out;
        }
        @keyframes confirmFadeIn  { from { opacity:0 } to { opacity:1 } }
        @keyframes confirmFadeOut { from { opacity:1 } to { opacity:0 } }
        @keyframes confirmSlideUp {
          from { transform: translateY(30px) scale(0.95); opacity:0 }
          to   { transform: translateY(0)   scale(1);    opacity:1 }
        }
        .custom-confirm-modal {
          background: ${isDarkMode
            ? 'linear-gradient(145deg,#1e2530,#171c24)'
            : 'linear-gradient(145deg,#ffffff,#f8f9fa)'};
          border: 1px solid ${isDarkMode ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.05)'};
          border-radius: 24px;
          box-shadow: ${isDarkMode ? '0 25px 80px rgba(0,0,0,0.6)' : '0 25px 60px rgba(0,0,0,0.2)'};
          max-width: 500px; width: 90%; overflow: hidden;
          animation: confirmSlideUp 0.35s cubic-bezier(0.34,1.56,0.64,1);
        }
        .confirm-header {
          background: ${isDarkMode
            ? 'linear-gradient(135deg,#2d4a3e,#1e3a2f)'
            : 'linear-gradient(135deg,#87B382,#689962)'};
          padding: 25px 30px;
          display: flex; align-items: center; gap: 15px;
          border-bottom: 1px solid ${isDarkMode ? 'rgba(255,255,255,0.05)' : 'transparent'};
        }
        .confirm-icon  { font-size: 2.5rem; }
        .confirm-title {
          color: ${isDarkMode ? '#e8f5e9' : 'white'};
          font-size: 1.4rem; font-weight: 700; margin: 0;
          font-family: 'Quicksand', sans-serif;
        }
        .confirm-body { padding: 30px; }
        .confirm-main-message {
          font-size: 1.1rem; color: ${isDarkMode ? '#e2e8f0' : '#374151'};
          line-height: 1.6; margin: 0 0 15px 0; font-weight: 600;
        }
        .confirm-details {
          background: ${isDarkMode ? 'rgba(255,255,255,0.04)' : '#F9FAFB'};
          padding: 20px; border-radius: 12px;
          border-left: 4px solid ${isDarkMode ? '#4ade80' : '#87B382'};
          margin-top: 15px; font-size: 0.95rem;
          color: ${isDarkMode ? '#a0aec0' : '#6B7280'};
          line-height: 1.8; white-space: pre-line;
        }
        .confirm-actions {
          display: flex; gap: 12px; padding: 0 30px 30px 30px;
        }
        .confirm-btn {
          flex: 1; display: flex; align-items: center; justify-content: center;
          gap: 8px; padding: 15px 25px; border: none; border-radius: 14px;
          font-size: 1rem; font-weight: 700;
          font-family: 'Quicksand', sans-serif; cursor: pointer; transition: all 0.3s;
        }
        .confirm-btn:hover { transform: translateY(-3px); }
        .confirm-btn-cancel {
          background: ${isDarkMode
            ? 'linear-gradient(135deg,#4a2c2c,#3a2020)'
            : 'linear-gradient(135deg,#FEE2E2,#FECACA)'};
          color: ${isDarkMode ? '#f87171' : '#DC2626'};
          border: 1px solid ${isDarkMode ? 'rgba(248,113,113,0.3)' : '#fca5a5'};
        }
        .confirm-btn-ok {
          background: ${isDarkMode
            ? 'linear-gradient(135deg,#22c55e,#16a34a)'
            : 'linear-gradient(135deg,#87B382,#689962)'};
          color: white;
        }
        .confirm-btn .btn-icon { font-size: 1.2rem; }
        @media (max-width: 600px) {
          .confirm-actions { flex-direction: column; padding: 0 20px 20px; }
        }
      </style>
    `;

    document.body.appendChild(overlay);

    const btnOk     = overlay.querySelector('#confirmOk');
    const btnCancel = overlay.querySelector('#confirmCancel');

    const cleanup = (result) => {
      overlay.style.animation = 'confirmFadeOut 0.2s ease-out forwards';
      setTimeout(() => {
        if (document.body.contains(overlay)) document.body.removeChild(overlay);
        resolve(result);
      }, 200);
    };

    btnOk.addEventListener('click', () => cleanup(true));
    if (btnCancel) btnCancel.addEventListener('click', () => cleanup(false));
    overlay.addEventListener('click', (e) => { if (e.target === overlay) cleanup(false); });

    const handleEsc = (e) => {
      if (e.key === 'Escape') { cleanup(false); document.removeEventListener('keydown', handleEsc); }
    };
    document.addEventListener('keydown', handleEsc);
    setTimeout(() => btnOk.focus(), 100);
  });
};

// =============================================================================
//  PART 4: ADD DEBTOR (with debt surcharge)
// =============================================================================

async function addDebtor() {
  const customerName = document.getElementById('debtorCustomerName').value.trim();
  const contact      = document.getElementById('debtorContact').value.trim();

  if (!customerName) {
    alert('⚠️ Please enter customer name!');
    document.getElementById('debtorCustomerName').focus();
    return;
  }
  if (selectedLoanProducts.length === 0) {
    alert('⚠️ Please select at least one product!');
    return;
  }

  // ── Calculate subtotal ───────────────────────────────────────────────────
  let subtotal = 0;
  selectedLoanProducts.forEach(item => { subtotal += item.price * item.quantity; });
  subtotal = parseFloat(subtotal.toFixed(2));

  // ── Apply debt surcharge ─────────────────────────────────────────────────
  const surchargePercent = parseFloat(window.storeSettings?.debtSurcharge || 0);
  const surchargeAmount  = parseFloat(((surchargePercent / 100) * subtotal).toFixed(2));
  const grandTotal       = parseFloat((subtotal + surchargeAmount).toFixed(2));

  const now = new Date();
  const dateTime = now.toLocaleString('en-US', {
    year: 'numeric', month: 'long', day: 'numeric',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true
  });

  const itemsList = selectedLoanProducts.map(p => `${p.name} (×${p.quantity})`).join(', ');
  const amountLine = surchargePercent > 0
    ? `Subtotal: ₱${subtotal.toFixed(2)}\nSurcharge (${surchargePercent}%): +₱${surchargeAmount.toFixed(2)}\nTotal: ₱${grandTotal.toFixed(2)}`
    : `Total Amount: ₱${grandTotal.toFixed(2)}`;

  const confirmMessage =
    `Add debtor with the following details?\n\n` +
    `Customer: ${customerName}\n` +
    `Contact: ${contact || 'N/A'}\n` +
    `Items: ${itemsList}\n` +
    `${amountLine}\n` +
    `Date & Time: ${dateTime}`;

  const confirmed = await customConfirm(confirmMessage, 'Add New Debtor', {
    icon: '👤', okText: 'Add Debtor', cancelText: 'Cancel'
  });
  if (!confirmed) return;

  try {
    // ── Deduct stock ─────────────────────────────────────────────────────────
    const productsList = await DB.getProducts();
    for (const item of selectedLoanProducts) {
      const product = productsList.find(p => p.id === item.id);
      if (product) {
        const newQty = parseFloat(product.quantity || 0) - item.quantity;
        if (newQty < 0) { alert(`⚠️ Insufficient stock for ${product.name}!`); return; }
        await DB.updateProduct(item.id, { quantity: newQty });
      }
    }

    // ── Build debtor record ──────────────────────────────────────────────────
    await DB.addDebtor({
      name:              customerName,
      contact:           contact,
      items:             selectedLoanProducts.map(item => ({
        product_id: item.id, name: item.name,
        price: item.price, cost: item.cost, quantity: item.quantity
      })),
      original_total:    subtotal,
      surcharge_percent: surchargePercent,
      surcharge_amount:  surchargeAmount,
      total_debt:        grandTotal,
      date_borrowed:     new Date().toISOString(),
      paid:              false
    });

    await renderDebtors();
    if (typeof renderProfit === 'function') await renderProfit();
    if (typeof renderSales  === 'function') await renderSales();

    const successAmount = surchargePercent > 0
      ? `₱${subtotal.toFixed(2)} + ₱${surchargeAmount.toFixed(2)} surcharge = ₱${grandTotal.toFixed(2)}`
      : `₱${grandTotal.toFixed(2)}`;

    await customConfirm(
      `Debtor successfully added!\n\nCustomer: ${customerName}\nAmount: ${successAmount}`,
      'Debtor Added',
      { icon: '✅', okText: 'Great!', cancelText: '' }
    );

  } catch (error) {
    console.error('Error adding debtor:', error);
    alert(`❌ Failed to add debtor: ${error.message}\n\nPlease check the console for details.`);
    // Attempt to restore stock
    try {
      const productsList = await DB.getProducts();
      for (const item of selectedLoanProducts) {
        const product = productsList.find(p => p.id === item.id);
        if (product) {
          await DB.updateProduct(item.id, { quantity: parseFloat(product.quantity || 0) + item.quantity });
        }
      }
    } catch (restoreError) {
      console.error('Failed to restore product quantities:', restoreError);
    }
  }
}

// =============================================================================
//  PART 5: MARK AS PAID & DELETE
// =============================================================================

async function markAsPaid(debtorId) {
  try {
    const debtors = await DB.getDebtors();
    const debtor  = debtors.find(d => d.id === debtorId);
    if (!debtor) { alert('⚠️ Debtor not found!'); return; }

    const amount       = parseFloat(debtor.total_debt || 0);
    const customerName = debtor.name || 'Unknown';

    const confirmed = await customConfirm(
      `Mark this debt as paid?\n\nCustomer: ${customerName}\nAmount: ₱${amount.toFixed(2)}\n\nThis will record the payment and move it to paid debts.`,
      'Mark Debt as Paid',
      { icon: '💰', okText: 'Mark as Paid', cancelText: 'Cancel' }
    );
    if (!confirmed) return;

    await DB.updateDebtor(debtorId, { paid: true, date_paid: new Date().toISOString() });

    // ── Record the payment as a sale so it shows in sales performance ────────
    // NOTE: payment_method 'credit-paid' is used so debtors.js can filter
    //       these out of the sales performance view in profit.js if needed.
    const items = debtor.items || [];
    let totalProfit = 0;
    const saleItems = items.map(item => {
      const price = parseFloat(item.price || 0);
      const cost  = parseFloat(item.cost  || 0);
      const qty   = parseFloat(item.quantity || 0);
      totalProfit += (price - cost) * qty;
      return {
        product_id: item.product_id || item.product || item.id || null,
        name: item.name || item.product_name || '',
        quantity: qty, price, cost
      };
    });

    try {
      await DB.addSale({
        total:          amount,
        profit:         totalProfit,
        payment_method: 'credit-paid',
        items:          saleItems
      });
    } catch (saleError) {
      console.error('Error creating sale record:', saleError);
    }

    await renderDebtors();
    if (typeof renderProfit === 'function') await renderProfit();
    if (typeof renderSales  === 'function') await renderSales();

    await customConfirm(
      `Debt successfully marked as paid!\n\nCustomer: ${customerName}\nAmount: ₱${amount.toFixed(2)}`,
      'Payment Recorded',
      { icon: '✅', okText: 'Great!', cancelText: '' }
    );

  } catch (error) {
    console.error('Error marking as paid:', error);
    try {
      const refreshed = await DB.getDebtors();
      const isNowPaid = refreshed.find(d => d.id === debtorId)?.paid;
      if (isNowPaid) {
        await renderDebtors();
        if (typeof renderProfit === 'function') await renderProfit();
        if (typeof renderSales  === 'function') await renderSales();
      } else {
        alert(`❌ Failed to mark as paid: ${error.message}`);
      }
    } catch {
      alert(`❌ Failed to mark as paid: ${error.message}`);
    }
  }
}

async function deleteDebtor(debtorId) {
  try {
    const debtors = await DB.getDebtors();
    const debtor  = debtors.find(d => d.id === debtorId);
    if (!debtor) { alert('⚠️ Debtor not found!'); return; }

    const amount       = parseFloat(debtor.total_debt || 0);
    const customerName = debtor.name || 'Unknown';
    const isPaid       = debtor.paid || false;

    const confirmed = await customConfirm(
      `Are you sure you want to delete this debt record?\n\nCustomer: ${customerName}\nAmount: ₱${amount.toFixed(2)}\nStatus: ${isPaid ? 'Paid' : 'Unpaid'}\n\n${!isPaid
        ? '⚠️ WARNING: This debt is unpaid! The loaned items will NOT be returned to inventory automatically.\n\n'
        : ''}This action cannot be undone!`,
      'Delete Debt Record',
      { icon: '🗑️', okText: 'Delete', cancelText: 'Keep It' }
    );
    if (!confirmed) return;

    let returnToInventory = false;
    if (!isPaid) {
      returnToInventory = await customConfirm(
        `Do you want to return the loaned items back to inventory?\n\nClick "Return Items" to restore stock.\nClick "Don't Return" to keep inventory as is.`,
        'Return Items to Inventory?',
        { icon: '📦', okText: 'Return Items', cancelText: "Don't Return" }
      );
    }

    if (returnToInventory && !isPaid) {
      const products = await DB.getProducts();
      for (const item of (debtor.items || [])) {
        const productId = item.product || item.product_id;
        const product   = products.find(p => p.id === productId);
        if (product) {
          await DB.updateProduct(productId, {
            quantity: parseFloat(product.quantity || 0) + parseFloat(item.quantity || 0)
          });
        }
      }
    }

    await DB.deleteDebtor(debtorId);
    await renderDebtors();
    if (returnToInventory && typeof renderInventory === 'function') await renderInventory();

    await customConfirm(
      returnToInventory
        ? `Debt record deleted and items returned to inventory!\n\nCustomer: ${customerName}`
        : `Debt record deleted.\n\nCustomer: ${customerName}`,
      'Record Deleted',
      { icon: '✅', okText: 'Done', cancelText: '' }
    );

  } catch (error) {
    console.error('Error deleting debtor:', error);
    alert(`❌ Failed to delete debtor: ${error.message}`);
  }
}

async function clearAllPaidDebtors() {
  try {
    const debtors     = await DB.getDebtors();
    const paidDebtors = debtors.filter(d => d.paid);

    if (paidDebtors.length === 0) {
      await customConfirm('There are no paid debts to clear.', 'Nothing to Clear',
        { icon: '📭', okText: 'OK', cancelText: '' });
      return;
    }

    const confirmed = await customConfirm(
      `Are you sure you want to delete all ${paidDebtors.length} paid debt record${paidDebtors.length !== 1 ? 's' : ''}?\n\nThis action cannot be undone!`,
      'Clear All Paid Debts',
      { icon: '🧹', okText: 'Clear All', cancelText: 'Cancel' }
    );
    if (!confirmed) return;

    await DB.clearPaidDebtors();
    await renderDebtors();

    await customConfirm(
      `Successfully cleared ${paidDebtors.length} paid debt record${paidDebtors.length !== 1 ? 's' : ''}.`,
      'Cleared!',
      { icon: '✅', okText: 'Done', cancelText: '' }
    );

  } catch (error) {
    console.error('Error clearing paid debtors:', error);
    alert(`❌ Failed to clear paid debtors: ${error.message}`);
  }
}

// =============================================================================
//  EXPORTS
// =============================================================================

window.addDebtor           = addDebtor;
window.markAsPaid          = markAsPaid;
window.deleteDebtor        = deleteDebtor;
window.clearAllPaidDebtors = clearAllPaidDebtors;

console.log('✅ debtors.js loaded — 6-card summary, no DB changes required.');