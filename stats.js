(function (global) {
  'use strict';

  var STORE = global.PANSUAN_STORE;

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatNum(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function format1(n) {
    var v = Math.round(Number(n) * 10) / 10;
    return Number.isInteger(v) ? String(v) : v.toFixed(1);
  }

  function formatDeltaText(deltaPct, comparable, currLoggedDays) {
    if (!comparable) {
      if (!currLoggedDays || currLoggedDays < 3) return '记录满 3 天后可对比上期';
      return '上期记录不足 2 天，暂不对比';
    }
    if (deltaPct === null || deltaPct === undefined) return '暂无可比数据';
    if (deltaPct === 0) return '与上期持平 0.0%';
    var sign = deltaPct > 0 ? '+' : '';
    return '较上期 ' + sign + deltaPct.toFixed(1) + '%';
  }

  function getDeltaCls(deltaPct, positiveIsGood, comparable) {
    if (!comparable || deltaPct === null || deltaPct === undefined || deltaPct === 0) return 'delta-neutral';
    if (positiveIsGood) return deltaPct > 0 ? 'delta-good' : 'delta-warn';
    return deltaPct > 0 ? 'delta-warn' : 'delta-good';
  }

  function buildVerdict(stats, profile) {
    var curr = stats.current;
    var pWord = stats.mode === 'month' ? '月' : '周';

    if (curr.loggedDays === 0) {
      return '本' + pWord + '暂无饮食记录，去「配餐」夹几道菜或载入示例看看效果';
    }

    var metRate = curr.loggedDays > 0 ? Math.round((curr.proteinMetDays / curr.loggedDays) * 100) : 0;
    if (stats.comparable && stats.deltaProteinPct !== null && Math.abs(stats.deltaProteinPct) >= 3) {
      var dir = stats.deltaProteinPct > 0 ? '提升 +' : '变化 ';
      return '本' + pWord + '日均蛋白较上' + pWord + dir + stats.deltaProteinPct.toFixed(1) + '%，达标 ' + curr.proteinMetDays + '/' + curr.loggedDays + ' 天';
    }

    if (curr.loggedDays < 3) {
      return '本' + pWord + '已记录 ' + curr.loggedDays + ' 天，满 3 天后将自动对比上' + pWord + '变化';
    }

    if (metRate >= 70) {
      return '本' + pWord + '节奏很稳，蛋白达标 ' + curr.proteinMetDays + '/' + curr.loggedDays + ' 天（' + metRate + '%）';
    }

    var protTarget = Number(profile.proteinTarget) || 125;
    var gap = Math.max(0, Math.round(protTarget - curr.avgProtein));
    if (gap > 0) {
      return '本' + pWord + '已记 ' + curr.loggedDays + ' 天，日均蛋白离目标还差约 ' + gap + 'g';
    }
    return '本' + pWord + '已记录 ' + curr.loggedDays + ' 天，继续保持食堂配餐节奏';
  }

  function buildTrendSvg(curr, chartMetric, profile) {
    var isProt = chartMetric === 'protein';
    var targetVal = isProt ? (Number(profile.proteinTarget) || 125) : (Number(profile.kcalTarget) || 1750);
    var color = isProt ? '#C8643C' : '#2F4A3E';
    var unit = isProt ? 'g' : 'kcal';

    var days = curr.days || [];
    var logged = days.filter(function (d) { return d.hasData; });

    if (logged.length === 0) {
      return '<div class="chart-empty">本周期暂无可绘制的每日趋势数据</div>';
    }

    var values = logged.map(function (d) { return isProt ? d.protein : d.kcal; });
    var maxData = Math.max.apply(null, values);
    var maxVal = Math.max(targetVal * 1.15, maxData * 1.12, 10);

    var W = 360;
    var H = 172;
    var padL = 38;
    var padR = 12;
    var padT = 22;
    var padB = 28;
    var plotW = W - padL - padR;
    var plotH = H - padT - padB;

    function xForIndex(idx) {
      if (days.length <= 1) return padL + plotW / 2;
      return padL + (idx / (days.length - 1)) * plotW;
    }

    function yForVal(v) {
      var ratio = Math.max(0, Math.min(1, v / maxVal));
      return padT + plotH - ratio * plotH;
    }

    var targetY = yForVal(targetVal);
    var baseY = padT + plotH;

    var points = [];
    days.forEach(function (d, idx) {
      if (!d.hasData) return;
      var val = isProt ? d.protein : d.kcal;
      points.push({
        x: xForIndex(idx),
        y: yForVal(val),
        val: val,
        label: d.shortLabel
      });
    });

    var polyCoords = points.map(function (p) {
      return p.x.toFixed(1) + ',' + p.y.toFixed(1);
    }).join(' ');

    var areaPath = '';
    if (points.length >= 2) {
      var first = points[0];
      var last = points[points.length - 1];
      areaPath = 'M ' + first.x.toFixed(1) + ' ' + baseY.toFixed(1) + ' ' +
        points.map(function (p) { return 'L ' + p.x.toFixed(1) + ' ' + p.y.toFixed(1); }).join(' ') +
        ' L ' + last.x.toFixed(1) + ' ' + baseY.toFixed(1) + ' Z';
    }

    var dotR = days.length > 10 ? 2.8 : 3.8;
    var dotsSvg = points.map(function (p) {
      return '<circle cx="' + p.x.toFixed(1) + '" cy="' + p.y.toFixed(1) + '" r="' + dotR + '" fill="' + color + '" stroke="#FFFFFF" stroke-width="1.2"></circle>';
    }).join('');

    var startLabel = days[0] ? days[0].shortLabel : '';
    var midIdx = Math.floor((days.length - 1) / 2);
    var midLabel = days[midIdx] ? days[midIdx].shortLabel : '';
    var midX = xForIndex(midIdx);
    var endLabel = days[days.length - 1] ? days[days.length - 1].shortLabel : '';

    var targetLabel = '目标 ' + formatNum(targetVal) + (isProt ? 'g' : '');
    var labelY = Math.max(12, targetY - 5);
    var maxTickStr = formatNum(Math.round(maxVal));

    return '<svg class="trend-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="每日' + (isProt ? '蛋白' : '热量') + '趋势折线图">' +
      '<line x1="' + padL + '" y1="' + baseY + '" x2="' + (W - padR) + '" y2="' + baseY + '" stroke="#E6E1D8" stroke-width="1"></line>' +
      '<line x1="' + padL + '" y1="' + targetY.toFixed(1) + '" x2="' + (W - padR) + '" y2="' + targetY.toFixed(1) + '" stroke="' + color + '" stroke-width="1" stroke-dasharray="4 4" stroke-opacity="0.6"></line>' +
      '<text x="' + (padL - 5) + '" y="' + (padT + 4) + '" text-anchor="end" font-size="11" fill="#6B6F6A">' + maxTickStr + '</text>' +
      '<text x="' + (padL - 5) + '" y="' + (baseY + 3) + '" text-anchor="end" font-size="11" fill="#6B6F6A">0</text>' +
      '<text x="' + (W - padR) + '" y="' + labelY.toFixed(1) + '" text-anchor="end" font-size="11" fill="' + color + '">' + targetLabel + '</text>' +
      (areaPath ? '<path d="' + areaPath + '" fill="' + color + '" fill-opacity="0.11"></path>' : '') +
      (points.length >= 2 ? '<polyline fill="none" stroke="' + color + '" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" points="' + polyCoords + '"></polyline>' : '') +
      dotsSvg +
      '<text x="' + padL + '" y="' + (H - 6) + '" text-anchor="start" font-size="11" fill="#6B6F6A">' + escapeHtml(startLabel) + '</text>' +
      '<text x="' + midX.toFixed(1) + '" y="' + (H - 6) + '" text-anchor="middle" font-size="11" fill="#6B6F6A">' + escapeHtml(midLabel) + '</text>' +
      '<text x="' + (W - padR) + '" y="' + (H - 6) + '" text-anchor="end" font-size="11" fill="#6B6F6A">' + escapeHtml(endLabel) + '</text>' +
    '</svg>' +
    '<div class="chart-foot">' +
      '<span>日均 ' + (isProt ? format1(curr.avgProtein) : formatNum(curr.avgKcal)) + ' ' + unit + '</span>' +
      '<span>最高 ' + (isProt ? format1(maxData) : formatNum(maxData)) + ' ' + unit + '</span>' +
    '</div>';
  }

  function renderStatsView(containerEl, uiStats) {
    var state = STORE.getState();
    var profile = state.profile;
    var stats = STORE.getPeriodStats(uiStats.mode, uiStats.offset);
    var curr = stats.current;
    var prev = stats.prev;
    var hasDemo = STORE.hasDemoHistory();

    // 1. Period controls
    var controlsHtml =
      '<section class="stats-controls">' +
        '<div class="segmented-inline stats-mode-seg">' +
          '<button type="button" class="seg-opt' + (uiStats.mode === 'week' ? ' is-active' : '') + '" data-stats-mode="week">周</button>' +
          '<button type="button" class="seg-opt' + (uiStats.mode === 'month' ? ' is-active' : '') + '" data-stats-mode="month">月</button>' +
        '</div>' +
        '<div class="period-nav">' +
          '<button type="button" class="period-arrow" data-stats-step="-1" aria-label="上一周期">‹</button>' +
          '<div class="period-label-wrap">' +
            '<span class="period-main">' + escapeHtml(curr.label) + '</span>' +
            '<span class="period-sub">' + escapeHtml(curr.rangeText) + '</span>' +
          '</div>' +
          '<button type="button" class="period-arrow" data-stats-step="1"' + (uiStats.offset >= 0 ? ' disabled' : '') + ' aria-label="下一周期">›</button>' +
        '</div>' +
      '</section>';

    // 2. Demo helper bar
    var demoHtml = '';
    if (hasDemo) {
      demoHtml =
        '<div class="demo-banner">' +
          '<span>当前包含 14 天示例数据用于预览（不影响你的真实记录）</span>' +
          '<button type="button" class="ghost-btn-sm" data-clear-demo="1">清除示例数据</button>' +
        '</div>';
    } else if (curr.loggedDays < 2) {
      demoHtml =
        '<div class="demo-banner is-prompt">' +
          '<span>记录满 2 天即可看完整趋势，也可以先看看效果</span>' +
          '<button type="button" class="ghost-btn-sm" data-seed-demo="1">载入 14 天示例体验</button>' +
        '</div>';
    }

    // 3. Verdict & Comparison Card (训记 Fig 1)
    var cmpMetric = uiStats.compareMetric || 'kcal';
    var cmpCurrVal = cmpMetric === 'protein' ? curr.avgProtein : (cmpMetric === 'cost' ? curr.avgCost : curr.avgKcal);
    var cmpPrevVal = cmpMetric === 'protein' ? prev.avgProtein : (cmpMetric === 'cost' ? prev.avgCost : prev.avgKcal);
    var cmpMax = Math.max(cmpCurrVal, cmpPrevVal, 1);
    var cmpCurrPct = cmpCurrVal > 0 ? Math.max(8, Math.round((cmpCurrVal / cmpMax) * 100)) : 0;
    var cmpPrevPct = cmpPrevVal > 0 ? Math.max(8, Math.round((cmpPrevVal / cmpMax) * 100)) : 0;
    var cmpUnit = cmpMetric === 'protein' ? 'g/天' : (cmpMetric === 'cost' ? '元/天' : 'kcal/天');
    var cmpCurrStr = cmpMetric === 'kcal' ? formatNum(cmpCurrVal) : format1(cmpCurrVal);
    var cmpPrevStr = cmpMetric === 'kcal' ? formatNum(cmpPrevVal) : format1(cmpPrevVal);
    var cmpBarCls = cmpMetric === 'protein' ? 'bar-terracotta' : (cmpMetric === 'cost' ? 'bar-dark' : 'bar-ink');
    var cmpDelta = cmpMetric === 'protein' ? stats.deltaProteinPct : (cmpMetric === 'cost' ? stats.deltaCostPct : stats.deltaKcalPct);

    var compareHtml =
      '<section class="stats-card">' +
        '<div class="stats-eyebrow">当期饮食评价</div>' +
        '<div class="verdict-title">' + escapeHtml(buildVerdict(stats, profile)) + '</div>' +
        '<div class="cmp-pills">' +
          '<button type="button" class="cmp-pill' + (cmpMetric === 'kcal' ? ' is-active' : '') + '" data-compare-metric="kcal">热量</button>' +
          '<button type="button" class="cmp-pill' + (cmpMetric === 'protein' ? ' is-active' : '') + '" data-compare-metric="protein">蛋白</button>' +
          '<button type="button" class="cmp-pill' + (cmpMetric === 'cost' ? ' is-active' : '') + '" data-compare-metric="cost">花销</button>' +
        '</div>' +
        '<div class="cmp-row">' +
          '<div class="cmp-head">' +
            '<span><strong class="serif-num cmp-num">' + cmpCurrStr + '</strong> <small>' + cmpUnit + '</small></span>' +
            '<span class="cmp-period-tag">' + escapeHtml(curr.shortLabel) + '</span>' +
          '</div>' +
          '<div class="cmp-track"><div class="cmp-fill ' + cmpBarCls + '" style="width:' + cmpCurrPct + '%"></div></div>' +
          '<div class="cmp-range">' + escapeHtml(curr.rangeText) + '</div>' +
        '</div>' +
        '<div class="cmp-row">' +
          '<div class="cmp-head">' +
            '<span><strong class="serif-num cmp-num">' + cmpPrevStr + '</strong> <small>' + cmpUnit + '</small></span>' +
            '<span class="cmp-period-tag">' + escapeHtml(prev.shortLabel) + '</span>' +
          '</div>' +
          '<div class="cmp-track"><div class="cmp-fill bar-prev" style="width:' + cmpPrevPct + '%"></div></div>' +
          '<div class="cmp-range">' + escapeHtml(prev.rangeText) + '</div>' +
        '</div>' +
        '<div class="cmp-delta-foot ' + getDeltaCls(cmpDelta, cmpMetric === 'protein', stats.comparable) + '">' +
          '日均变化：' + formatDeltaText(cmpDelta, stats.comparable, curr.loggedDays) +
        '</div>' +
      '</section>';

    // 4. 2x2 Core Stat Cards
    var metRate = curr.loggedDays > 0 ? Math.round((curr.proteinMetDays / curr.loggedDays) * 100) : 0;
    var gridHtml =
      '<section class="stats-grid-2">' +
        '<div class="mini-stat-card">' +
          '<div class="mini-stat-k">日均热量</div>' +
          '<div class="mini-stat-v"><strong class="serif-num">' + formatNum(curr.avgKcal) + '</strong><span>kcal</span></div>' +
          '<div class="mini-stat-sub">' + formatDeltaText(stats.deltaKcalPct, stats.comparable, curr.loggedDays) + '</div>' +
        '</div>' +
        '<div class="mini-stat-card">' +
          '<div class="mini-stat-k">日均蛋白</div>' +
          '<div class="mini-stat-v"><strong class="serif-num accent-text">' + format1(curr.avgProtein) + '</strong><span>g</span></div>' +
          '<div class="mini-stat-sub">' + formatDeltaText(stats.deltaProteinPct, stats.comparable, curr.loggedDays) + '</div>' +
        '</div>' +
        '<div class="mini-stat-card">' +
          '<div class="mini-stat-k">蛋白达标</div>' +
          '<div class="mini-stat-v"><strong class="serif-num">' + curr.proteinMetDays + '</strong><span>/ ' + curr.loggedDays + ' 天</span></div>' +
          '<div class="mini-stat-sub">达标率 ' + metRate + '%</div>' +
        '</div>' +
        '<div class="mini-stat-card">' +
          '<div class="mini-stat-k">本期花销</div>' +
          '<div class="mini-stat-v"><strong class="serif-num">¥' + format1(curr.totalCost) + '</strong></div>' +
          '<div class="mini-stat-sub">日均 ¥' + format1(curr.avgCost) + '</div>' +
        '</div>' +
      '</section>';

    // 5. Daily Trend SVG Chart (训记 Fig 3)
    var chartMetric = uiStats.chartMetric || 'kcal';
    var chartHtml =
      '<section class="stats-card">' +
        '<div class="card-head-row">' +
          '<div class="stats-card-title">每日趋势</div>' +
          '<div class="cmp-pills">' +
            '<button type="button" class="cmp-pill' + (chartMetric === 'kcal' ? ' is-active' : '') + '" data-chart-metric="kcal">热量</button>' +
            '<button type="button" class="cmp-pill' + (chartMetric === 'protein' ? ' is-active' : '') + '" data-chart-metric="protein">蛋白</button>' +
          '</div>' +
        '</div>' +
        buildTrendSvg(curr, chartMetric, profile) +
      '</section>';

    // 6. Canteen Eating Profile (训记 Fig 2 inspired)
    var topDishesHtml = '';
    if (curr.topDishes.length === 0) {
      topDishesHtml = '<div class="profile-empty">暂无高频菜品记录</div>';
    } else {
      var maxQty = curr.topDishes[0].totalQty || 1;
      topDishesHtml = curr.topDishes.map(function (item) {
        var wPct = Math.max(15, Math.round((item.totalQty / maxQty) * 100));
        var dotCls = item.tag === 'rec' ? 'dot-rec' : (item.tag === 'warn' ? 'dot-warn' : (item.tag === 'avoid' ? 'dot-avoid' : 'dot-neutral'));
        return '<div class="top-dish-row">' +
          '<div class="top-dish-left">' +
            '<span class="status-dot ' + dotCls + '"></span>' +
            '<span class="top-dish-name">' + escapeHtml(item.name) + '</span>' +
          '</div>' +
          '<div class="top-dish-bar-wrap">' +
            '<div class="top-dish-bar" style="width:' + wPct + '%"></div>' +
          '</div>' +
          '<div class="top-dish-right">' + format1(item.totalQty) + '份 · ¥' + format1(item.totalCost) + '</div>' +
        '</div>';
      }).join('');
    }

    var kmApprox = (curr.totalKcalSaved / 60).toFixed(1);
    var profileHtml =
      '<section class="stats-card">' +
        '<div class="stats-card-title">食堂吃法画像</div>' +
        '<div class="macro-block">' +
          '<div class="macro-label-row"><span>三大营养素供能比</span><span>日均碳水 ' + format1(curr.avgCarbs) + 'g · 脂肪 ' + format1(curr.avgFat) + 'g</span></div>' +
          '<div class="macro-stack">' +
            (curr.carbsPct > 0 ? '<div class="macro-seg seg-carbs" style="width:' + curr.carbsPct + '%"></div>' : '') +
            (curr.proteinPct > 0 ? '<div class="macro-seg seg-prot" style="width:' + curr.proteinPct + '%"></div>' : '') +
            (curr.fatPct > 0 ? '<div class="macro-seg seg-fat" style="width:' + curr.fatPct + '%"></div>' : '') +
          '</div>' +
          '<div class="macro-legend">' +
            '<span><i class="leg-dot leg-carbs"></i>碳水 ' + curr.carbsPct + '%</span>' +
            '<span><i class="leg-dot leg-prot"></i>蛋白 ' + curr.proteinPct + '%</span>' +
            '<span><i class="leg-dot leg-fat"></i>脂肪 ' + curr.fatPct + '%</span>' +
          '</div>' +
        '</div>' +
        '<div class="rinse-summary-box">' +
          '<div class="rinse-summary-title">过水控油战绩</div>' +
          '<div class="rinse-summary-text">' +
            (curr.totalRinseCount > 0
              ? '本期过水 <strong>' + curr.totalRinseCount + '</strong> 次 · 累计少吃油脂 <strong>' + format1(curr.totalFatSaved) + 'g</strong> · 约减少 <strong>' + formatNum(curr.totalKcalSaved) + ' kcal</strong>（约等于少跑 ' + kmApprox + ' 公里）'
              : '本期暂未记录过水菜品，打到偏油食堂菜时可勾选「过水控油」') +
          '</div>' +
        '</div>' +
        '<div class="top-dishes-block">' +
          '<div class="top-dishes-head">高频菜品 Top 5</div>' +
          topDishesHtml +
        '</div>' +
      '</section>';

    // 7. Local Backup Card (with preview confirm, undo, and copyable text fallback)
    var importConfirmHtml = '';
    if (uiStats.pendingImport) {
      importConfirmHtml =
        '<div class="import-confirm-box">' +
          '<div class="import-confirm-text">检测到 <strong>' + uiStats.pendingImport.daysCount + '</strong> 天记录、<strong>' + uiStats.pendingImport.templatesCount + '</strong> 个常用搭配、<strong>' + uiStats.pendingImport.customCount + '</strong> 道自定义菜，确认覆盖当前数据吗？</div>' +
          '<div class="import-confirm-ops">' +
            '<button type="button" class="ghost-btn-sm" data-cancel-import="1">取消</button>' +
            '<button type="button" class="primary-btn-sm" data-confirm-import="1">确认覆盖导入</button>' +
          '</div>' +
        '</div>';
    }

    var backupTextHtml = '';
    if (uiStats.showBackupText) {
      backupTextHtml =
        '<div class="backup-text-wrap">' +
          '<div class="backup-desc">微信/内置浏览器无法下载文件时，可长按全选复制下方文本保存：</div>' +
          '<textarea class="backup-textarea" readonly rows="4">' + escapeHtml(STORE.exportBackupJson()) + '</textarea>' +
        '</div>';
    }

    var pasteImportHtml = '';
    if (uiStats.showPasteImport) {
      pasteImportHtml =
        '<div class="backup-text-wrap">' +
          '<textarea id="pasteImportInput" class="backup-textarea" rows="4" placeholder="粘贴之前复制的盘算备份 JSON 文本...">' + escapeHtml(uiStats.pasteDraft || '') + '</textarea>' +
          '<div class="import-confirm-ops">' +
            '<button type="button" class="ghost-btn-sm" data-paste-import-toggle="0">收起</button>' +
            '<button type="button" class="primary-btn-sm" data-parse-paste-import="1">解析并预览</button>' +
          '</div>' +
        '</div>';
    }

    var backupHtml =
      '<section class="stats-card">' +
        '<div class="backup-row">' +
          '<div class="backup-info">' +
            '<div class="stats-card-title">本地数据备份</div>' +
            '<div class="backup-desc">记录仅保存在本机浏览器，建议定期复制或导出备份</div>' +
          '</div>' +
        '</div>' +
        '<div class="backup-ops-grid">' +
          '<button type="button" class="ghost-btn-sm" data-copy-backup="1">复制备份文本</button>' +
          '<button type="button" class="ghost-btn-sm" data-export-backup="1">下载备份文件</button>' +
          '<button type="button" class="ghost-btn-sm" data-import-backup-trigger="1">从文件导入</button>' +
          '<button type="button" class="ghost-btn-sm" data-paste-import-toggle="1">粘贴文本导入</button>' +
          (STORE.canUndoImport() ? '<button type="button" class="ghost-btn-sm" data-undo-import="1">撤销导入</button>' : '') +
          '<input type="file" id="backupFileInput" accept=".json,application/json" hidden>' +
        '</div>' +
        pasteImportHtml +
        importConfirmHtml +
        backupTextHtml +
        (uiStats.backupMsg ? '<div class="backup-msg">' + escapeHtml(uiStats.backupMsg) + '</div>' : '') +
      '</section>';

    containerEl.innerHTML = controlsHtml + demoHtml + compareHtml + gridHtml + chartHtml + profileHtml + backupHtml;
  }

  global.PANSUAN_STATS = {
    renderStatsView: renderStatsView
  };
})(window);
