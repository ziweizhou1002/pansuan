(function (global) {
  'use strict';

  var DATA = global.PANSUAN_DATA;
  var STORE = global.PANSUAN_STORE;
  var CARD = global.PANSUAN_CARD;
  var STATS = global.PANSUAN_STATS;

  var ui = {
    activeView: 'planner',
    activeMeal: 'lunch',
    activeCategory: 'all',
    searchQuery: '',
    showAllForMeal: false,
    adviceCollapsed: false,
    editingPriceDishId: null,
    selectedQuickCatId: 'lean-meat',
    currentCardDataUrl: '',
    confirmClearArmed: false,
    confirmDelTplId: null,
    lastKnownToday: STORE.getTodayKey(),
    stats: {
      mode: 'week',
      offset: 0,
      compareMetric: 'kcal',
      chartMetric: 'kcal',
      backupMsg: '',
      pendingImport: null,
      pendingImportRaw: '',
      showBackupText: false,
      showPasteImport: false,
      pasteDraft: ''
    }
  };

  var clearArmTimer = null;
  var delTplTimer = null;
  var cardRenderSeq = 0;
  var pendingOverwriteAction = null;

  function el(id) {
    return global.document.getElementById(id);
  }

  function scrollToTop() {
    if (global.scrollTo) {
      global.scrollTo({ top: 0, behavior: 'auto' });
    }
  }

  function formatNum(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function formatMacro(val) {
    var r = Math.round(Number(val) * 10) / 10;
    return Number.isInteger(r) ? String(r) : r.toFixed(1);
  }

  function formatPrice(p) {
    var v = Math.round(Number(p) * 10) / 10;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }

  function formatQty(qty) {
    return String(Number(qty));
  }

  function getTagMeta(tag) {
    if (tag === 'rec') return { label: '推荐', cls: 'tag-rec', dot: 'dot-rec' };
    if (tag === 'warn') return { label: '注意', cls: 'tag-warn', dot: 'dot-warn' };
    if (tag === 'avoid') return { label: '避坑', cls: 'tag-avoid', dot: 'dot-avoid' };
    return { label: '', cls: '', dot: 'dot-neutral' };
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function renderHeaderAndDock() {
    var state = STORE.getState();
    var totals = STORE.calcTotals();
    var profile = state.profile;
    var activeDate = STORE.getActiveDate();
    var todayKey = STORE.getTodayKey();
    var isToday = activeDate === todayKey;

    el('activeDateLabel').textContent = STORE.formatShortDate(activeDate) + (isToday ? ' · 今天' : '');
    el('dateNextBtn').disabled = isToday;
    el('backTodayBtn').hidden = isToday;
    el('headerGoalSummary').textContent = '目标 ' + formatNum(profile.kcalTarget);

    el('kcalCurrent').textContent = formatNum(totals.kcal);
    el('kcalTargetText').textContent = '/ ' + formatNum(profile.kcalTarget) + ' kcal';
    var kcalPct = Math.min(100, Math.round((totals.kcal / Math.max(1, profile.kcalTarget)) * 100));
    el('kcalBar').style.width = kcalPct + '%';

    el('protCurrent').textContent = Math.round(totals.protein);
    el('protTargetText').textContent = '/ ' + Math.round(profile.proteinTarget) + ' g';
    var protPct = Math.min(100, Math.round((totals.protein / Math.max(1, profile.proteinTarget)) * 100));
    el('protBar').style.width = protPct + '%';

    // Segmented meal buttons
    var segHtml = DATA.MEALS.map(function (m) {
      var mData = totals.byMeal[m.id];
      var activeCls = ui.activeMeal === m.id ? ' is-active' : '';
      var hasDot = mData && mData.count > 0
        ? '<span class="meal-badge">' + mData.kcal + '</span>'
        : '';
      return '<button type="button" class="meal-seg-btn' + activeCls + '" data-meal="' + m.id + '">' +
        '<span>' + m.label + '</span>' + hasDot + '</button>';
    }).join('');
    el('mealSegmented').innerHTML = segHtml;

    // Empty tray card (only show when entire day is empty, or current meal is empty and search is blank)
    var emptyCard = el('emptyTrayCard');
    var hasAnyToday = totals.count > 0;
    var activeMealCount = totals.byMeal[ui.activeMeal] ? totals.byMeal[ui.activeMeal].count : 0;

    if (!ui.searchQuery && !hasAnyToday) {
      emptyCard.hidden = false;
      el('emptyTrayTitle').textContent = isToday ? '今天还没夹菜' : (STORE.formatShortDate(activeDate) + ' 还没夹菜');
      el('emptyTrayDesc').textContent = '点选下方菜品加入「' + getMealLabel(ui.activeMeal) + '」，或直接套用模板';
      el('reuseLastBtn').hidden = !STORE.hasLastMeals();
      el('loadPresetBtn').hidden = false;
    } else if (!ui.searchQuery && hasAnyToday && activeMealCount === 0) {
      emptyCard.hidden = false;
      el('emptyTrayTitle').textContent = getMealLabel(ui.activeMeal) + '暂无菜品';
      el('emptyTrayDesc').textContent = '在下方点选加入本餐，不吃的餐次不会出现在打卡图里';
      el('reuseLastBtn').hidden = true;
      el('loadPresetBtn').hidden = true;
    } else {
      emptyCard.hidden = true;
    }

    // Protein advice bar
    var advice = STORE.getProteinAdvice(totals, profile);
    var adviceBar = el('adviceBar');
    if (totals.count === 0) {
      adviceBar.hidden = true;
    } else {
      adviceBar.hidden = false;
      var adviceDot = el('adviceDot');
      adviceDot.className = 'advice-dot ' + (advice.status === 'done' ? 'is-done' : 'is-gap');
      el('adviceText').textContent = ui.adviceCollapsed ? '蛋白建议（点击展开）' : advice.text;
      el('adviceText').classList.toggle('is-collapsed', ui.adviceCollapsed);
      el('adviceChevron').textContent = ui.adviceCollapsed ? '展开' : '收起';
      el('adviceToggleBtn').setAttribute('aria-expanded', String(!ui.adviceCollapsed));
    }

    // Bottom tray bar
    el('traySummaryMain').textContent = totals.count + ' 道 · ' + formatNum(totals.kcal) + ' kcal · ¥' + formatPrice(totals.cost);
    el('traySummarySub').textContent = totals.count > 0
      ? '蛋白 ' + formatMacro(totals.protein) + 'g · 脂肪 ' + formatMacro(totals.fat) + 'g · 点看托盘'
      : '点击查看常用整天搭配';
  }

  function getMealLabel(mealId) {
    for (var i = 0; i < DATA.MEALS.length; i++) {
      if (DATA.MEALS[i].id === mealId) return DATA.MEALS[i].label;
    }
    return '午餐';
  }

  function renderCategoryChips() {
    var html = DATA.CATEGORIES.map(function (cat) {
      var isActive = ui.activeCategory === cat.id;
      var activeCls = isActive ? ' is-active' : '';
      return '<button type="button" role="tab" aria-selected="' + String(isActive) + '" class="cat-chip' + activeCls + '" data-cat="' + escapeHtml(cat.id) + '">' + escapeHtml(cat.label) + '</button>';
    }).join('');
    el('categoryChips').innerHTML = html;
  }

  function getCategoryLabel(catId) {
    for (var i = 0; i < DATA.CATEGORIES.length; i++) {
      if (DATA.CATEGORIES[i].id === catId) return DATA.CATEGORIES[i].label;
    }
    return '';
  }

  function dishMatchesMeal(dish, mealId) {
    if (!Array.isArray(dish.meals) || dish.meals.length === 0) return true;
    return dish.meals.indexOf(mealId) !== -1;
  }

  function renderDishList() {
    var all = STORE.getAllDishes();
    var q = ui.searchQuery.trim().toLowerCase();

    var catMatched = all.filter(function (dish) {
      var matchCat = ui.activeCategory === 'all' || dish.category === ui.activeCategory;
      var matchQuery = !q ||
        dish.name.toLowerCase().indexOf(q) !== -1 ||
        (dish.note && dish.note.toLowerCase().indexOf(q) !== -1);
      return matchCat && matchQuery;
    });

    var filtered = catMatched;
    var hiddenByMealCount = 0;
    var autoExpandedCategory = false;

    if (!q && !ui.showAllForMeal) {
      var mealMatched = catMatched.filter(function (dish) {
        var alreadySelected = Boolean(STORE.findMealEntry(ui.activeMeal, dish.id));
        return alreadySelected || dishMatchesMeal(dish, ui.activeMeal);
      });

      if (ui.activeCategory !== 'all' && mealMatched.length === 0 && catMatched.length > 0) {
        filtered = catMatched;
        autoExpandedCategory = true;
      } else {
        filtered = mealMatched;
        hiddenByMealCount = catMatched.length - mealMatched.length;
      }
    }

    if (filtered.length === 0) {
      el('dishList').innerHTML =
        '<div class="empty-search">' +
        '<p>没找到“' + escapeHtml(ui.searchQuery) + '”</p>' +
        '<button type="button" class="secondary-btn" id="emptyToAddBtn">+ 临时加这道菜</button>' +
        '</div>';
      var btn = el('emptyToAddBtn');
      if (btn) {
        btn.addEventListener('click', function () {
          openAddDishSheet(ui.searchQuery.trim());
        });
      }
      return;
    }

    var hintHtml = autoExpandedCategory
      ? '<div class="meal-filter-hint"><span>' + getMealLabel(ui.activeMeal) + '较少选「' + getCategoryLabel(ui.activeCategory) + '」，已展开全部</span></div>'
      : '';

    var html = filtered.map(function (dish) {
      var entry = STORE.findMealEntry(ui.activeMeal, dish.id);
      var selected = Boolean(entry && entry.qty > 0);
      var stats = selected ? STORE.calcEntryStats(entry) : null;
      var tagMeta = getTagMeta(dish.tag);

      var displayKcal = selected ? stats.kcal : dish.kcal;
      var displayProt = selected ? stats.protein : dish.protein;
      var displayUnit = selected ? STORE.formatScaledUnit(dish.unit, entry.qty) : dish.unit;
      var displayUnitPrice = selected ? stats.unitPrice : STORE.getDishPrice(dish);
      var isEditingPrice = ui.editingPriceDishId === dish.id;

      var safeDishId = escapeHtml(dish.id);
      var tagPill = tagMeta.label
        ? '<span class="dish-tag ' + tagMeta.cls + '">' + tagMeta.label + '</span>'
        : '';

      var customDelInline = dish.isCustom
        ? '<button type="button" class="custom-del-inline" data-del-custom="' + safeDishId + '" aria-label="删除自定义菜品' + escapeHtml(dish.name) + '">删除</button>'
        : '';

      var stepperHtml = selected
        ? '<div class="stepper">' +
            '<button type="button" class="step-btn" data-step="-1" data-dish="' + safeDishId + '" aria-label="减少份量">−</button>' +
            '<span class="step-val">' + formatQty(entry.qty) + '</span>' +
            '<button type="button" class="step-btn" data-step="1" data-dish="' + safeDishId + '" aria-label="增加份量">+</button>' +
          '</div>'
        : '<div class="stepper">' +
            '<button type="button" class="step-btn step-add-only" data-step="1" data-dish="' + safeDishId + '" aria-label="添加' + escapeHtml(dish.name) + '">+</button>' +
          '</div>';

      var totalPricePrefix = selected
        ? '<span class="meta-strong">总价 ¥' + formatPrice(stats.cost) + '</span><span>·</span>'
        : '';

      var metaPriceHtml = isEditingPrice
        ? '<span class="price-edit-wrap">' +
            '<span>单价 ¥</span>' +
            '<input type="number" class="inline-price-input" data-dish-price-input="' + safeDishId + '" value="' + formatPrice(displayUnitPrice) + '" min="0" max="500" step="0.5">' +
            '<button type="button" class="price-ok-btn" data-dish-price-ok="' + safeDishId + '">确定</button>' +
          '</span>'
        : '<button type="button" class="inline-price-btn" data-edit-dish-price="' + safeDishId + '">单价 ¥' + formatPrice(displayUnitPrice) + ' 改价</button>';

      var expandedHtml = '';
      if (selected && dish.oily) {
        expandedHtml =
          '<div class="dish-subrow">' +
            '<button type="button" class="rinse-toggle' + (stats.rinsedApplied ? ' is-on' : '') + '" data-rinse-entry="' + escapeHtml(entry.id) + '">' +
              '<span class="rinse-check">' + (stats.rinsedApplied ? '✓' : '') + '</span>' +
              '<span>过水控油</span>' +
              (stats.rinsedApplied ? '<span class="rinse-save">-' + stats.kcalSaved + ' kcal / -' + formatMacro(stats.fatSaved) + 'g 脂</span>' : '') +
            '</button>' +
          '</div>';
      }

      return '<article class="dish-row' + (selected ? ' is-selected' : '') + '" data-dish-row="' + safeDishId + '">' +
        '<div class="dish-main">' +
          '<div class="dish-info">' +
            '<div class="dish-title-line">' +
              '<span class="status-dot ' + tagMeta.dot + '"></span>' +
              '<span class="dish-name">' + escapeHtml(dish.name) + '</span>' +
              tagPill +
              customDelInline +
            '</div>' +
            '<div class="dish-meta">' +
              '<span>' + escapeHtml(displayUnit) + '</span>' +
              '<span>·</span>' +
              '<span class="meta-strong">' + displayKcal + ' kcal</span>' +
              '<span>·</span>' +
              '<span>蛋白 ' + formatMacro(displayProt) + 'g</span>' +
              '<span>·</span>' +
              totalPricePrefix +
              metaPriceHtml +
            '</div>' +
          '</div>' +
          stepperHtml +
        '</div>' +
        expandedHtml +
      '</article>';
    }).join('');

    var mealToggleHtml = '';
    if (!q && !autoExpandedCategory) {
      var mealLabel = getMealLabel(ui.activeMeal);
      if (!ui.showAllForMeal && hiddenByMealCount > 0) {
        mealToggleHtml =
          '<div class="meal-filter-bar">' +
            '<span>已按「' + mealLabel + '」隐藏 ' + hiddenByMealCount + ' 道其余菜品</span>' +
            '<button type="button" class="ghost-btn-sm" data-toggle-show-all="1">显示全部菜品</button>' +
          '</div>';
      } else if (ui.showAllForMeal) {
        mealToggleHtml =
          '<div class="meal-filter-bar">' +
            '<span>当前已展开全部菜品</span>' +
            '<button type="button" class="ghost-btn-sm" data-toggle-show-all="0">仅看' + mealLabel + '常选</button>' +
          '</div>';
      }
    }

    el('dishList').innerHTML = hintHtml + html + mealToggleHtml;
  }

  function renderAll() {
    el('storageWarn').hidden = !STORE.getStorageError();
    var isStats = ui.activeView === 'stats';
    el('viewSwitch').querySelectorAll('[data-view]').forEach(function (btn) {
      var active = btn.getAttribute('data-view') === ui.activeView;
      btn.classList.toggle('is-active', active);
      btn.setAttribute('aria-selected', String(active));
    });

    el('plannerHeaderArea').hidden = isStats;
    el('plannerView').hidden = isStats;
    el('bottomDock').hidden = isStats;
    el('statsView').hidden = !isStats;

    if (isStats) {
      STATS.renderStatsView(el('statsView'), ui.stats);
    } else {
      renderHeaderAndDock();
      renderCategoryChips();
      renderDishList();
    }
  }

  // Bottom sheet helpers
  function openSheet(sheetId) {
    closeAllSheets(true);
    el('sheetBackdrop').hidden = false;
    el(sheetId).hidden = false;
    global.document.body.classList.add('sheet-open');
  }

  function closeAllSheets(keepBackdrop) {
    ['targetSheet', 'traySheet', 'addDishSheet', 'cardSheet'].forEach(function (id) {
      el(id).hidden = true;
    });
    if (!keepBackdrop) {
      el('sheetBackdrop').hidden = true;
      global.document.body.classList.remove('sheet-open');
    }
  }

  // Sheet 1: Target settings
  var draftProfile = null;

  function clearTargetError() {
    var errEl = el('targetFormError');
    if (errEl) {
      errEl.hidden = true;
      errEl.textContent = '';
    }
    ['weightInput', 'kcalTargetInput', 'protTargetInput', 'dayCountInput'].forEach(function (id) {
      var input = el(id);
      if (input) input.classList.remove('is-invalid');
    });
  }

  function showTargetError(msg, invalidFieldId) {
    clearTargetError();
    var errEl = el('targetFormError');
    if (errEl) {
      errEl.textContent = msg;
      errEl.hidden = false;
    }
    if (invalidFieldId && el(invalidFieldId)) {
      el(invalidFieldId).classList.add('is-invalid');
    }
  }

  function recalcDraftTargetsFromWeight() {
    if (!draftProfile) return false;
    var wRaw = String(el('weightInput').value || '').trim();
    var wVal = Number(wRaw);
    if (!wRaw || !isFinite(wVal) || wVal < 35 || wVal > 180) {
      showTargetError('请输入有效体重（35–180 kg），再自动更新推荐目标', 'weightInput');
      return false;
    }
    draftProfile.weight = wVal;
    var rec = STORE.calcRecommendedTargets(draftProfile.gender, wVal, draftProfile.goal);
    draftProfile.kcalTarget = rec.kcalTarget;
    draftProfile.proteinTarget = rec.proteinTarget;
    clearTargetError();
    syncTargetSheetUI();
    return true;
  }

  function openTargetSheet() {
    var p = STORE.getState().profile;
    draftProfile = {
      gender: p.gender,
      weight: p.weight,
      goal: p.goal,
      kcalTarget: p.kcalTarget,
      proteinTarget: p.proteinTarget,
      dayCount: p.dayCount || 1
    };
    clearTargetError();
    syncTargetSheetUI();
    openSheet('targetSheet');
  }

  function syncTargetSheetUI() {
    el('weightInput').value = draftProfile.weight;
    el('kcalTargetInput').value = draftProfile.kcalTarget;
    el('protTargetInput').value = draftProfile.proteinTarget;
    el('dayCountInput').value = draftProfile.dayCount;

    var genderBtns = el('genderSegment').querySelectorAll('.seg-opt');
    genderBtns.forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-gender') === draftProfile.gender);
    });

    var goalBtns = el('goalSegment').querySelectorAll('.seg-opt');
    goalBtns.forEach(function (b) {
      b.classList.toggle('is-active', b.getAttribute('data-goal') === draftProfile.goal);
    });

    var hintMap = {
      cut: '减脂蛋白建议：1.6–2.0 g/kg 体重（男生约 1.8，女生约 1.6）',
      maintain: '维持蛋白建议：1.4–1.6 g/kg 体重',
      bulk: '增肌蛋白建议：1.6–2.2 g/kg 体重'
    };
    el('recommendHint').textContent = hintMap[draftProfile.goal] || hintMap.cut;
  }

  // Sheet 2: Tray Details & Templates
  function renderTraySheet() {
    var state = STORE.getState();
    var totals = STORE.calcTotals();
    var activeDate = STORE.getActiveDate();
    var isToday = activeDate === STORE.getTodayKey();
    var dateShort = isToday ? '今日' : STORE.formatShortDate(activeDate).split(' ')[0];

    el('traySheetTitle').textContent = dateShort + '托盘与常用整天搭配';
    el('clearTodayBtn').textContent = ui.confirmClearArmed
      ? '将删除' + (isToday ? '当日' : dateShort) + '记录且不计入统计，再点一次确认'
      : '清空' + dateShort + '记录';
    el('clearTodayBtn').classList.toggle('is-armed', ui.confirmClearArmed);

    el('traySheetStats').innerHTML =
      '<div class="stat-pill"><span class="stat-k">热量</span><strong class="serif-num">' + formatNum(totals.kcal) + '</strong><span>kcal</span></div>' +
      '<div class="stat-pill"><span class="stat-k">蛋白</span><strong class="serif-num accent-text">' + formatMacro(totals.protein) + '</strong><span>g</span></div>' +
      '<div class="stat-pill"><span class="stat-k">碳水</span><strong>' + formatMacro(totals.carbs) + '</strong><span>g</span></div>' +
      '<div class="stat-pill"><span class="stat-k">脂肪</span><strong>' + formatMacro(totals.fat) + '</strong><span>g</span></div>' +
      '<div class="stat-pill"><span class="stat-k">花销</span><strong>¥' + formatPrice(totals.cost) + '</strong></div>';

    var listHtml = '';
    DATA.MEALS.forEach(function (m) {
      var mData = totals.byMeal[m.id];
      if (!mData || mData.items.length === 0) return;

      var rows = mData.items.map(function (item) {
        var dish = item.stats.dish;
        var safePair = escapeHtml(m.id) + '|' + escapeHtml(item.entry.id);
        var scaledUnit = STORE.formatScaledUnit(dish.unit, item.entry.qty);
        var unitPriceHint = Number(item.entry.qty) !== 1
          ? '（单价 ¥' + formatPrice(item.stats.unitPrice) + '）'
          : '';
        return '<div class="tray-item-row">' +
          '<div class="tray-item-info">' +
            '<span class="tray-item-name">' + escapeHtml(dish.name) + ' · ' + escapeHtml(scaledUnit) + '</span>' +
            '<span class="tray-item-meta">' + item.stats.kcal + ' kcal · 蛋白 ' + formatMacro(item.stats.protein) + 'g · 脂肪 ' + formatMacro(item.stats.fat) + 'g · 总价 ¥' + formatPrice(item.stats.cost) + unitPriceHint + '</span>' +
          '</div>' +
          '<div class="tray-item-ops">' +
            (dish.oily
              ? '<button type="button" class="mini-pill' + (item.stats.rinsedApplied ? ' is-on' : '') + '" data-sheet-rinse="' + safePair + '">过水</button>'
              : '') +
            '<button type="button" class="mini-del" data-sheet-del="' + safePair + '">移除</button>' +
          '</div>' +
        '</div>';
      }).join('');

      listHtml += '<div class="tray-meal-group">' +
        '<div class="tray-meal-head"><span>' + escapeHtml(m.label) + '</span><span>' + mData.kcal + ' kcal</span></div>' +
        rows +
      '</div>';
    });

    el('traySheetList').innerHTML = listHtml || '<div class="empty-tray-sheet">托盘还是空的，先去点几道菜或直接套用下方整天模板</div>';
    el('reuseFromSheetBtn').disabled = !STORE.hasLastMeals();

    // Render saved + built-in presets
    var tplHtml = '';
    state.templates.forEach(function (tpl) {
      var safeTplId = escapeHtml(tpl.id);
      var isArmed = ui.confirmDelTplId === tpl.id;
      var tplStats = STORE.calcTotalsForMeals(tpl.meals);
      tplHtml += '<div class="tpl-card">' +
        '<div class="tpl-info">' +
          '<div class="tpl-name">' + escapeHtml(tpl.name) + '</div>' +
          '<div class="tpl-desc">个人收藏整天搭配 · ' + tplStats.count + ' 道菜 · ' + formatNum(tplStats.kcal) + ' kcal</div>' +
        '</div>' +
        '<div class="tpl-ops">' +
          '<button type="button" class="ghost-btn-sm" data-apply-user-tpl="' + safeTplId + '">套用</button>' +
          '<button type="button" class="mini-del' + (isArmed ? ' is-armed' : '') + '" data-del-user-tpl="' + safeTplId + '">' + (isArmed ? '确认?' : '删') + '</button>' +
        '</div>' +
      '</div>';
    });

    DATA.BUILT_IN_PRESETS.forEach(function (preset) {
      var safePresetId = escapeHtml(preset.id);
      tplHtml += '<div class="tpl-card">' +
        '<div class="tpl-info">' +
          '<div class="tpl-name">' + escapeHtml(preset.name) + '</div>' +
          '<div class="tpl-desc">' + escapeHtml(preset.desc) + '</div>' +
        '</div>' +
        '<div class="tpl-ops">' +
          '<button type="button" class="ghost-btn-sm" data-apply-builtin="' + safePresetId + '">套用</button>' +
        '</div>' +
      '</div>';
    });

    el('templatesList').innerHTML = tplHtml;
  }

  // Sheet 3: Custom dish
  function openAddDishSheet(prefillName) {
    el('customNameInput').value = prefillName || '';
    renderQuickCategoryChips();
    applyQuickCategory(ui.selectedQuickCatId);
    openSheet('addDishSheet');
  }

  function renderQuickCategoryChips() {
    var html = DATA.QUICK_CATEGORIES.map(function (qc) {
      var activeCls = ui.selectedQuickCatId === qc.id ? ' is-active' : '';
      return '<button type="button" class="quick-chip' + activeCls + '" data-quick-cat="' + qc.id + '">' + qc.label + '</button>';
    }).join('');
    el('quickCategoryChips').innerHTML = html;
  }

  function applyQuickCategory(qcId) {
    ui.selectedQuickCatId = qcId;
    var found = null;
    for (var i = 0; i < DATA.QUICK_CATEGORIES.length; i++) {
      if (DATA.QUICK_CATEGORIES[i].id === qcId) {
        found = DATA.QUICK_CATEGORIES[i];
        break;
      }
    }
    if (!found) return;
    el('customUnitInput').value = found.unit;
    el('customPriceInput').value = found.price;
    el('customKcalInput').value = found.kcal;
    el('customProtInput').value = found.protein;
    el('customCarbsInput').value = found.carbs;
    el('customFatInput').value = found.fat;
    el('customOilyInput').checked = found.oily;
    renderQuickCategoryChips();
  }

  // Sheet 4: Card preview
  function openCardSheet() {
    var prefs = STORE.getState().cardPrefs;
    el('showCostCheckbox').checked = prefs.showCost !== false;
    el('siteUrlInput').value = prefs.siteUrl || 'ziweizhou1002.github.io/pansuan';
    syncCardThemePills();
    openSheet('cardSheet');
    refreshCardPreview();
  }

  function syncCardThemePills() {
    var theme = STORE.getState().cardPrefs.theme || 'paper';
    el('cardThemePills').querySelectorAll('.theme-pill').forEach(function (btn) {
      btn.classList.toggle('is-active', btn.getAttribute('data-theme') === theme);
    });
  }

  function refreshCardPreview() {
    var state = STORE.getState();
    var totals = STORE.calcTotals();
    var activeDate = STORE.getActiveDate();
    var seq = ++cardRenderSeq;
    CARD.renderReceiptCard(state, totals, activeDate).then(function (dataUrl) {
      if (seq !== cardRenderSeq) return;
      ui.currentCardDataUrl = dataUrl;
      el('receiptPreviewImg').src = dataUrl;
    });
  }

  function bindEvents() {
    // Overwrite confirmation modal helpers
    function closeOverwriteModal() {
      pendingOverwriteAction = null;
      el('confirmBackdrop').hidden = true;
      el('overwriteConfirmModal').hidden = true;
    }

    function requestApplyFullDayMeals(sourceName, applyFn) {
      var totals = STORE.calcTotals();
      if (totals.count === 0) {
        applyFn();
        return;
      }

      var activeDate = STORE.getActiveDate();
      var isToday = activeDate === STORE.getTodayKey();
      var dateText = STORE.formatShortDate(activeDate) + (isToday ? '（今天）' : '');

      var mealLinesHtml = '';
      DATA.MEALS.forEach(function (m) {
        var mData = totals.byMeal[m.id];
        if (!mData || mData.items.length === 0) return;
        var dishNames = mData.items.map(function (it) {
          return escapeHtml(it.stats.dish.name) + ' ×' + formatQty(it.entry.qty);
        }).join('、');
        mealLinesHtml += '<div class="confirm-meal-line"><strong>' + escapeHtml(m.label) + '（' + mData.items.length + '道）</strong>：' + dishNames + '</div>';
      });

      el('overwriteSummaryBody').innerHTML =
        '<div>即将套用「' + escapeHtml(sourceName) + '」，替换以下整天记录：</div>' +
        '<div><strong>覆盖日期：</strong>' + escapeHtml(dateText) + '</div>' +
        mealLinesHtml +
        '<div>当前共 ' + totals.count + ' 道 · ' + formatNum(totals.kcal) + ' kcal · 蛋白 ' + formatMacro(totals.protein) + 'g</div>';

      pendingOverwriteAction = applyFn;
      el('confirmBackdrop').hidden = false;
      el('overwriteConfirmModal').hidden = false;
    }

    el('cancelOverwriteBtn').addEventListener('click', closeOverwriteModal);
    el('confirmBackdrop').addEventListener('click', closeOverwriteModal);
    el('confirmOverwriteBtn').addEventListener('click', function () {
      var action = pendingOverwriteAction;
      closeOverwriteModal();
      if (action) action();
    });
    global.document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !el('overwriteConfirmModal').hidden) {
        closeOverwriteModal();
      }
    });

    // View switch (配餐 | 统计)
    el('viewSwitch').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-view]');
      if (!btn) return;
      ui.activeView = btn.getAttribute('data-view');
      ui.stats.backupMsg = '';
      renderAll();
      scrollToTop();
    });

    // Date navigation
    el('datePrevBtn').addEventListener('click', function () {
      var prev = STORE.shiftDateKey(STORE.getActiveDate(), -1);
      STORE.setActiveDate(prev);
      ui.editingPriceDishId = null;
      renderAll();
    });

    el('dateNextBtn').addEventListener('click', function () {
      var next = STORE.shiftDateKey(STORE.getActiveDate(), 1);
      STORE.setActiveDate(next);
      ui.editingPriceDishId = null;
      renderAll();
    });

    el('backTodayBtn').addEventListener('click', function () {
      STORE.setActiveDate(STORE.getTodayKey());
      ui.editingPriceDishId = null;
      renderAll();
    });

    // Stats view interactions
    el('statsView').addEventListener('click', function (e) {
      var modeBtn = e.target.closest('[data-stats-mode]');
      if (modeBtn) {
        ui.stats.mode = modeBtn.getAttribute('data-stats-mode');
        ui.stats.offset = 0;
        renderAll();
        return;
      }

      var stepBtn = e.target.closest('[data-stats-step]');
      if (stepBtn && !stepBtn.disabled) {
        var delta = Number(stepBtn.getAttribute('data-stats-step'));
        ui.stats.offset = Math.min(0, ui.stats.offset + delta);
        renderAll();
        return;
      }

      var cmpBtn = e.target.closest('[data-compare-metric]');
      if (cmpBtn) {
        ui.stats.compareMetric = cmpBtn.getAttribute('data-compare-metric');
        renderAll();
        return;
      }

      var chartBtn = e.target.closest('[data-chart-metric]');
      if (chartBtn) {
        ui.stats.chartMetric = chartBtn.getAttribute('data-chart-metric');
        renderAll();
        return;
      }

      if (e.target.closest('[data-seed-demo]')) {
        STORE.seedDemoHistory();
        ui.stats.backupMsg = '';
        renderAll();
        return;
      }

      if (e.target.closest('[data-clear-demo]')) {
        STORE.clearDemoHistory();
        ui.stats.backupMsg = '';
        renderAll();
        return;
      }

      if (e.target.closest('[data-copy-backup]')) {
        ui.stats.showBackupText = true;
        var text = STORE.exportBackupJson();
        if (global.navigator && global.navigator.clipboard && global.navigator.clipboard.writeText) {
          global.navigator.clipboard.writeText(text).then(function () {
            ui.stats.backupMsg = '备份 JSON 已复制到剪贴板，也可在下方全选备份';
            renderAll();
          }, function () {
            ui.stats.backupMsg = '已展开备份文本，请在下方长按全选复制';
            renderAll();
          });
        } else {
          ui.stats.backupMsg = '已展开备份文本，请在下方长按全选复制';
          renderAll();
        }
        return;
      }

      if (e.target.closest('[data-export-backup]')) {
        var jsonStr = STORE.exportBackupJson();
        var blob = new global.Blob([jsonStr], { type: 'application/json' });
        var url = global.URL.createObjectURL(blob);
        var a = global.document.createElement('a');
        a.href = url;
        a.download = 'pansuan-backup-' + STORE.getTodayKey() + '.json';
        global.document.body.appendChild(a);
        a.click();
        global.document.body.removeChild(a);
        global.URL.revokeObjectURL(url);
        ui.stats.showBackupText = true;
        ui.stats.backupMsg = '已触发文件下载（微信/内置浏览器如无反应请使用上方“复制备份文本”）';
        renderAll();
        return;
      }

      if (e.target.closest('[data-import-backup-trigger]')) {
        var fileInput = el('backupFileInput');
        if (fileInput) {
          fileInput.value = '';
          fileInput.click();
        }
        return;
      }

      var pasteToggleBtn = e.target.closest('[data-paste-import-toggle]');
      if (pasteToggleBtn) {
        ui.stats.showPasteImport = pasteToggleBtn.getAttribute('data-paste-import-toggle') === '1';
        if (!ui.stats.showPasteImport) ui.stats.pasteDraft = '';
        ui.stats.backupMsg = '';
        renderAll();
        return;
      }

      if (e.target.closest('[data-parse-paste-import]')) {
        var pasteEl = el('pasteImportInput');
        var rawText = pasteEl ? String(pasteEl.value || '').trim() : '';
        ui.stats.pasteDraft = rawText;
        if (!rawText) {
          ui.stats.backupMsg = '请先粘贴备份文本后再解析';
          renderAll();
          return;
        }
        if (rawText.length > 2 * 1024 * 1024) {
          ui.stats.backupMsg = '文本内容超过 2MB，请确认是否为有效备份';
          renderAll();
          return;
        }
        var pastePrev = STORE.previewBackupJson(rawText);
        if (!pastePrev.ok) {
          ui.stats.pendingImport = null;
          ui.stats.pendingImportRaw = '';
          ui.stats.backupMsg = pastePrev.error || '备份文本无效';
        } else {
          ui.stats.pendingImport = pastePrev;
          ui.stats.pendingImportRaw = rawText;
          ui.stats.showPasteImport = false;
          ui.stats.pasteDraft = '';
          ui.stats.backupMsg = '';
        }
        renderAll();
        return;
      }

      if (e.target.closest('[data-confirm-import]')) {
        if (ui.stats.pendingImportRaw) {
          var res = STORE.importBackupJson(ui.stats.pendingImportRaw);
          ui.stats.pendingImport = null;
          ui.stats.pendingImportRaw = '';
          ui.stats.showPasteImport = false;
          ui.stats.backupMsg = res.ok ? '已成功导入恢复历史记录（支持点击“撤销导入”还原）' : (res.error || '导入失败');
          renderAll();
        }
        return;
      }

      if (e.target.closest('[data-cancel-import]')) {
        ui.stats.pendingImport = null;
        ui.stats.pendingImportRaw = '';
        ui.stats.backupMsg = '已取消导入';
        renderAll();
        return;
      }

      if (e.target.closest('[data-undo-import]')) {
        if (STORE.undoLastImport()) {
          ui.stats.backupMsg = '已还原至导入前的数据';
        }
        renderAll();
      }
    });

    el('statsView').addEventListener('change', function (e) {
      if (e.target && e.target.id === 'backupFileInput') {
        var file = e.target.files && e.target.files[0];
        if (!file) return;
        if (file.size > 2 * 1024 * 1024) {
          ui.stats.pendingImport = null;
          ui.stats.pendingImportRaw = '';
          ui.stats.backupMsg = '文件超过 2MB，请选择有效的盘算备份';
          renderAll();
          return;
        }
        var reader = new global.FileReader();
        reader.onerror = function () {
          ui.stats.pendingImport = null;
          ui.stats.pendingImportRaw = '';
          ui.stats.backupMsg = '读取文件失败，请重试';
          renderAll();
        };
        reader.onload = function (ev) {
          var raw = String(ev.target.result || '');
          var preview = STORE.previewBackupJson(raw);
          if (!preview.ok) {
            ui.stats.pendingImport = null;
            ui.stats.pendingImportRaw = '';
            ui.stats.backupMsg = preview.error || '备份文件无效';
          } else {
            ui.stats.pendingImport = preview;
            ui.stats.pendingImportRaw = raw;
            ui.stats.backupMsg = '';
          }
          renderAll();
        };
        reader.readAsText(file);
      }
    });

    // Meal switch
    el('mealSegmented').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-meal]');
      if (!btn) return;
      ui.activeMeal = btn.getAttribute('data-meal');
      ui.showAllForMeal = false;
      ui.editingPriceDishId = null;
      renderAll();
      scrollToTop();
    });

    // Category chips
    el('categoryChips').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-cat]');
      if (!btn) return;
      ui.activeCategory = btn.getAttribute('data-cat');
      renderCategoryChips();
      renderDishList();
      scrollToTop();
    });

    // Search
    el('searchInput').addEventListener('input', function (e) {
      ui.searchQuery = e.target.value;
      el('clearSearchBtn').hidden = !ui.searchQuery;
      renderHeaderAndDock();
      renderDishList();
    });

    el('clearSearchBtn').addEventListener('click', function () {
      ui.searchQuery = '';
      el('searchInput').value = '';
      el('clearSearchBtn').hidden = true;
      renderHeaderAndDock();
      renderDishList();
    });

    // Empty tray quick actions
    el('reuseLastBtn').addEventListener('click', function () {
      requestApplyFullDayMeals('上次整天配餐', function () {
        if (STORE.applyLastMeals()) renderAll();
      });
    });

    el('loadPresetBtn').addEventListener('click', function () {
      var preset = DATA.BUILT_IN_PRESETS[0];
      if (preset) {
        requestApplyFullDayMeals(preset.name, function () {
          STORE.applyMealsObject(preset.meals);
          ui.activeMeal = 'lunch';
          renderAll();
        });
      }
    });

    // Dish list interactions
    el('dishList').addEventListener('click', function (e) {
      var toggleAllBtn = e.target.closest('[data-toggle-show-all]');
      if (toggleAllBtn) {
        ui.showAllForMeal = toggleAllBtn.getAttribute('data-toggle-show-all') === '1';
        renderDishList();
        return;
      }

      var stepBtn = e.target.closest('[data-step]');
      if (stepBtn) {
        var dishId = stepBtn.getAttribute('data-dish');
        var delta = Number(stepBtn.getAttribute('data-step'));
        var rowEl = stepBtn.closest('[data-dish-row]');
        var prevTop = rowEl ? rowEl.getBoundingClientRect().top : null;
        STORE.stepDishQty(ui.activeMeal, dishId, delta);
        ui.editingPriceDishId = null;
        renderAll();
        if (prevTop !== null) {
          var newRow = el('dishList').querySelector('[data-dish-row="' + dishId + '"]');
          if (newRow) {
            var newTop = newRow.getBoundingClientRect().top;
            var diff = newTop - prevTop;
            if (Math.abs(diff) > 1 && global.scrollBy) {
              global.scrollBy(0, diff);
            }
          }
        }
        return;
      }

      var rinseBtn = e.target.closest('[data-rinse-entry]');
      if (rinseBtn) {
        STORE.toggleEntryRinse(ui.activeMeal, rinseBtn.getAttribute('data-rinse-entry'));
        renderAll();
        return;
      }

      var editPriceBtn = e.target.closest('[data-edit-dish-price]');
      if (editPriceBtn) {
        ui.editingPriceDishId = editPriceBtn.getAttribute('data-edit-dish-price');
        renderDishList();
        var inp = el('dishList').querySelector('[data-dish-price-input="' + ui.editingPriceDishId + '"]');
        if (inp) {
          inp.focus();
          inp.select();
        }
        return;
      }

      var priceOkBtn = e.target.closest('[data-dish-price-ok]');
      if (priceOkBtn) {
        var pDishId = priceOkBtn.getAttribute('data-dish-price-ok');
        var input = el('dishList').querySelector('[data-dish-price-input="' + pDishId + '"]');
        if (input) {
          STORE.setDishPrice(pDishId, input.value);
        }
        ui.editingPriceDishId = null;
        renderAll();
        return;
      }

      var delCustomBtn = e.target.closest('[data-del-custom]');
      if (delCustomBtn) {
        STORE.deleteCustomDish(delCustomBtn.getAttribute('data-del-custom'));
        renderAll();
      }
    });

    el('dishList').addEventListener('keydown', function (e) {
      var input = e.target.closest('[data-dish-price-input]');
      if (!input) return;
      if (e.key === 'Enter') {
        e.preventDefault();
        var pDishId = input.getAttribute('data-dish-price-input');
        STORE.setDishPrice(pDishId, input.value);
        ui.editingPriceDishId = null;
        renderAll();
      } else if (e.key === 'Escape') {
        ui.editingPriceDishId = null;
        renderDishList();
      }
    });

    // Advice bar toggle
    el('adviceToggleBtn').addEventListener('click', function () {
      ui.adviceCollapsed = !ui.adviceCollapsed;
      renderHeaderAndDock();
    });

    // Close sheets
    el('sheetBackdrop').addEventListener('click', function () {
      closeAllSheets(false);
    });

    global.document.querySelectorAll('[data-close-sheet]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        closeAllSheets(false);
      });
    });

    // Target sheet
    el('openTargetBtn').addEventListener('click', openTargetSheet);

    el('genderSegment').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-gender]');
      if (!btn || !draftProfile) return;
      draftProfile.gender = btn.getAttribute('data-gender');
      if (!recalcDraftTargetsFromWeight()) {
        syncTargetSheetUI();
      }
    });

    el('goalSegment').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-goal]');
      if (!btn || !draftProfile) return;
      draftProfile.goal = btn.getAttribute('data-goal');
      if (!recalcDraftTargetsFromWeight()) {
        syncTargetSheetUI();
      }
    });

    ['weightInput', 'kcalTargetInput', 'protTargetInput', 'dayCountInput'].forEach(function (id) {
      var inp = el(id);
      if (inp) {
        inp.addEventListener('input', function () {
          clearTargetError();
        });
      }
    });

    el('applyRecommendBtn').addEventListener('click', function () {
      recalcDraftTargetsFromWeight();
    });

    el('saveTargetBtn').addEventListener('click', function () {
      if (!draftProfile) return;

      var wRaw = String(el('weightInput').value || '').trim();
      var wNum = Number(wRaw);
      if (!wRaw || !isFinite(wNum) || wNum < 35 || wNum > 180) {
        showTargetError('体重请输入 35–180 kg 之间的数值', 'weightInput');
        el('weightInput').focus();
        return;
      }

      var kRaw = String(el('kcalTargetInput').value || '').trim();
      var kNum = Number(kRaw);
      if (!kRaw || !isFinite(kNum) || kNum < 1000 || kNum > 5000) {
        showTargetError('每日热量目标请输入 1000–5000 kcal 之间的数值', 'kcalTargetInput');
        el('kcalTargetInput').focus();
        return;
      }

      var pRaw = String(el('protTargetInput').value || '').trim();
      var pNum = Number(pRaw);
      if (!pRaw || !isFinite(pNum) || pNum < 30 || pNum > 300) {
        showTargetError('每日蛋白目标请输入 30–300 g 之间的数值', 'protTargetInput');
        el('protTargetInput').focus();
        return;
      }

      var dRaw = String(el('dayCountInput').value || '').trim();
      var dNum = Number(dRaw);
      if (!dRaw || !isFinite(dNum) || !Number.isInteger(dNum) || dNum < 1 || dNum > 999) {
        showTargetError('打卡天数编号请输入 1–999 之间的整数', 'dayCountInput');
        el('dayCountInput').focus();
        return;
      }

      clearTargetError();
      STORE.updateProfile({
        gender: draftProfile.gender,
        weight: Math.round(wNum * 10) / 10,
        goal: draftProfile.goal,
        kcalTarget: Math.round(kNum),
        proteinTarget: Math.round(pNum),
        dayCount: dNum
      });
      closeAllSheets(false);
      renderAll();
    });

    // Tray sheet
    el('openTrayBtn').addEventListener('click', function () {
      renderTraySheet();
      openSheet('traySheet');
    });

    el('traySheetList').addEventListener('click', function (e) {
      var rinseBtn = e.target.closest('[data-sheet-rinse]');
      if (rinseBtn) {
        var parts = rinseBtn.getAttribute('data-sheet-rinse').split('|');
        STORE.toggleEntryRinse(parts[0], parts[1]);
        renderTraySheet();
        renderAll();
        return;
      }

      var delBtn = e.target.closest('[data-sheet-del]');
      if (delBtn) {
        var dParts = delBtn.getAttribute('data-sheet-del').split('|');
        STORE.setEntryQty(dParts[0], dParts[1], 0);
        renderTraySheet();
        renderAll();
      }
    });

    el('saveTemplateBtn').addEventListener('click', function () {
      var nameInput = el('templateNameInput');
      var saved = STORE.saveCurrentAsTemplate(nameInput.value);
      if (saved) {
        nameInput.value = '';
        renderTraySheet();
      }
    });

    el('reuseFromSheetBtn').addEventListener('click', function () {
      requestApplyFullDayMeals('上次整天配餐', function () {
        if (STORE.applyLastMeals()) {
          renderTraySheet();
          closeAllSheets(false);
          renderAll();
        }
      });
    });

    el('clearTodayBtn').addEventListener('click', function () {
      if (!ui.confirmClearArmed) {
        ui.confirmClearArmed = true;
        if (clearArmTimer) global.clearTimeout(clearArmTimer);
        clearArmTimer = global.setTimeout(function () {
          ui.confirmClearArmed = false;
          if (!el('traySheet').hidden) renderTraySheet();
        }, 4000);
        renderTraySheet();
        return;
      }
      if (clearArmTimer) global.clearTimeout(clearArmTimer);
      ui.confirmClearArmed = false;
      STORE.clearActiveDate();
      renderTraySheet();
      renderAll();
    });

    el('templatesList').addEventListener('click', function (e) {
      var userApply = e.target.closest('[data-apply-user-tpl]');
      if (userApply) {
        var tplId = userApply.getAttribute('data-apply-user-tpl');
        var list = STORE.getState().templates;
        for (var i = 0; i < list.length; i++) {
          if (list[i].id === tplId) {
            (function (tpl) {
              requestApplyFullDayMeals(tpl.name, function () {
                STORE.applyMealsObject(tpl.meals);
                closeAllSheets(false);
                renderAll();
              });
            })(list[i]);
            break;
          }
        }
        return;
      }

      var userDel = e.target.closest('[data-del-user-tpl]');
      if (userDel) {
        var delId = userDel.getAttribute('data-del-user-tpl');
        if (ui.confirmDelTplId !== delId) {
          ui.confirmDelTplId = delId;
          if (delTplTimer) global.clearTimeout(delTplTimer);
          delTplTimer = global.setTimeout(function () {
            ui.confirmDelTplId = null;
            if (!el('traySheet').hidden) renderTraySheet();
          }, 4000);
          renderTraySheet();
          return;
        }
        if (delTplTimer) global.clearTimeout(delTplTimer);
        ui.confirmDelTplId = null;
        STORE.deleteTemplate(delId);
        renderTraySheet();
        return;
      }

      var builtApply = e.target.closest('[data-apply-builtin]');
      if (builtApply) {
        var bId = builtApply.getAttribute('data-apply-builtin');
        for (var j = 0; j < DATA.BUILT_IN_PRESETS.length; j++) {
          if (DATA.BUILT_IN_PRESETS[j].id === bId) {
            (function (preset) {
              requestApplyFullDayMeals(preset.name, function () {
                STORE.applyMealsObject(preset.meals);
                closeAllSheets(false);
                renderAll();
              });
            })(DATA.BUILT_IN_PRESETS[j]);
            break;
          }
        }
      }
    });

    // Add custom dish sheet
    el('openAddDishBtn').addEventListener('click', function () {
      openAddDishSheet('');
    });

    el('quickCategoryChips').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-quick-cat]');
      if (!btn) return;
      applyQuickCategory(btn.getAttribute('data-quick-cat'));
    });

    el('confirmAddDishBtn').addEventListener('click', function () {
      var qc = null;
      for (var i = 0; i < DATA.QUICK_CATEGORIES.length; i++) {
        if (DATA.QUICK_CATEGORIES[i].id === ui.selectedQuickCatId) {
          qc = DATA.QUICK_CATEGORIES[i];
          break;
        }
      }
      STORE.addCustomDishAndSelect(ui.activeMeal, {
        name: el('customNameInput').value,
        category: qc ? qc.category : 'veg',
        unit: el('customUnitInput').value,
        price: el('customPriceInput').value,
        kcal: el('customKcalInput').value,
        protein: el('customProtInput').value,
        carbs: el('customCarbsInput').value,
        fat: el('customFatInput').value,
        oily: el('customOilyInput').checked,
        tag: qc ? qc.tag : 'neutral'
      });
      closeAllSheets(false);
      renderAll();
    });

    // Card sheet
    el('openCardBtn').addEventListener('click', openCardSheet);

    el('cardThemePills').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-theme]');
      if (!btn) return;
      STORE.updateCardPrefs({ theme: btn.getAttribute('data-theme') });
      syncCardThemePills();
      refreshCardPreview();
    });

    el('showCostCheckbox').addEventListener('change', function (e) {
      STORE.updateCardPrefs({ showCost: e.target.checked });
      refreshCardPreview();
    });

    el('siteUrlInput').addEventListener('change', function (e) {
      STORE.updateCardPrefs({ siteUrl: e.target.value.trim() || 'ziweizhou1002.github.io/pansuan' });
      refreshCardPreview();
    });

    el('downloadCardBtn').addEventListener('click', function () {
      if (!ui.currentCardDataUrl) return;
      var a = global.document.createElement('a');
      a.href = ui.currentCardDataUrl;
      a.download = 'pansuan-' + STORE.getActiveDate() + '.png';
      global.document.body.appendChild(a);
      a.click();
      global.document.body.removeChild(a);
    });

    global.document.addEventListener('visibilitychange', function () {
      if (global.document.visibilityState !== 'visible') return;
      var nowToday = STORE.getTodayKey();
      if (nowToday !== ui.lastKnownToday) {
        if (STORE.getActiveDate() === ui.lastKnownToday) {
          STORE.setActiveDate(nowToday);
        }
        ui.lastKnownToday = nowToday;
        renderAll();
      }
    });
  }

  function init() {
    bindEvents();
    renderAll();
  }

  global.document.addEventListener('DOMContentLoaded', init);
})(window);
