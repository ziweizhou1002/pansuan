(function (global) {
  'use strict';

  var THEMES = {
    paper: {
      bg: '#F6F3EE',
      card: '#FFFFFF',
      text: '#1F2421',
      sec: '#6B6F6A',
      muted: '#A3A59E',
      track: '#E9E1D3',
      kcalBar: '#2F4A3E',
      protBar: '#C8643C',
      line: '#DDD7CC',
      stamp: '#C8643C',
      dots: {
        rec: '#3E6B4C',
        warn: '#7A5A14',
        avoid: '#A5412F',
        neutral: '#A3A59E'
      }
    },
    oat: {
      bg: '#EDE5D7',
      card: '#F7F2E8',
      text: '#1F2421',
      sec: '#5E625D',
      muted: '#8E8F88',
      track: '#DFD4C1',
      kcalBar: '#2F4A3E',
      protBar: '#C8643C',
      line: '#D0C5B2',
      stamp: '#C8643C',
      dots: {
        rec: '#3E6B4C',
        warn: '#7A5A14',
        avoid: '#A5412F',
        neutral: '#8E8F88'
      }
    },
    ink: {
      bg: '#1D2420',
      card: '#242D28',
      text: '#F1EDE4',
      sec: '#A9B1AA',
      muted: '#778079',
      track: '#2F3A34',
      kcalBar: '#6FA188',
      protBar: '#E08A5F',
      line: '#333F38',
      stamp: '#E08A5F',
      dots: {
        rec: '#79B18A',
        warn: '#D2B065',
        avoid: '#E07D6B',
        neutral: '#778079'
      }
    }
  };

  var SANS_STACK = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", system-ui, -apple-system, sans-serif';
  var SERIF_STACK = '"DM Serif Display", "Georgia", "Times New Roman", "Songti SC", serif';

  function formatNumber(num) {
    return Math.round(num).toLocaleString('en-US');
  }

  function formatQty(qty) {
    var n = Number(qty);
    if (n === 0.5) return '半份';
    if (Number.isInteger(n)) return n + '份';
    return n + '份';
  }

  function formatPrice(price) {
    var p = Math.round(Number(price) * 10) / 10;
    return Number.isInteger(p) ? String(p) : p.toFixed(1);
  }

  function getDateHeader(dateKey) {
    if (dateKey && global.PANSUAN_STORE && global.PANSUAN_STORE.formatShortDate) {
      return global.PANSUAN_STORE.formatShortDate(dateKey);
    }
    var d = new Date();
    var m = String(d.getMonth() + 1).padStart(2, '0');
    var day = String(d.getDate()).padStart(2, '0');
    var weeks = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    return m + '.' + day + ' ' + weeks[d.getDay()];
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    var radius = Math.min(r, h / 2, w / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  function drawProgressBar(ctx, x, y, w, h, ratio, trackColor, fillColor) {
    ctx.save();
    drawRoundedRect(ctx, x, y, w, h, h / 2);
    ctx.fillStyle = trackColor;
    ctx.fill();

    var clamped = Math.max(0, Math.min(1, ratio));
    if (clamped > 0) {
      var fillW = Math.max(h, w * clamped);
      drawRoundedRect(ctx, x, y, Math.min(w, fillW), h, h / 2);
      ctx.fillStyle = fillColor;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawStamp(ctx, cx, cy, color) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-8 * Math.PI / 180);
    ctx.strokeStyle = color;
    ctx.fillStyle = color;

    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.arc(0, 0, 56, 0, Math.PI * 2);
    ctx.stroke();

    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(0, 0, 48, 0, Math.PI * 2);
    ctx.stroke();

    ctx.font = '700 22px ' + SANS_STACK;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('蛋白', 0, -12);
    ctx.fillText('达标', 0, 14);
    ctx.restore();
  }

  function truncateText(ctx, text, maxWidth) {
    if (ctx.measureText(text).width <= maxWidth) return text;
    var trimmed = text;
    while (trimmed.length > 1 && ctx.measureText(trimmed + '…').width > maxWidth) {
      trimmed = trimmed.slice(0, -1);
    }
    return trimmed + '…';
  }

  function renderReceiptCard(state, totals, activeDate) {
    var prefs = state.cardPrefs || {};
    var theme = THEMES[prefs.theme] || THEMES.paper;
    var profile = state.profile || {};
    var STORE = global.PANSUAN_STORE;
    var targetDate = activeDate || (STORE ? STORE.getActiveDate() : null);
    var isToday = !targetDate || !STORE || targetDate === STORE.getTodayKey();

    var readyPromise = (global.document && global.document.fonts && global.document.fonts.ready)
      ? global.document.fonts.ready
      : Promise.resolve();

    return readyPromise.then(function () {
      var W = 1242;
      var H = 1656;
      var PAD = 72;
      var CW = W - PAD * 2; // 1098

      var canvas = global.document.createElement('canvas');
      canvas.width = W;
      canvas.height = H;
      var ctx = canvas.getContext('2d');

      // Background
      ctx.fillStyle = theme.bg;
      ctx.fillRect(0, 0, W, H);

      // Subtle inner receipt border
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 2;
      drawRoundedRect(ctx, 28, 28, W - 56, H - 56, 24);
      ctx.stroke();

      // 1. Header (~8%)
      var displayDay = STORE && STORE.getDisplayDayCount
        ? STORE.getDisplayDayCount()
        : Math.max(1, Number(profile.dayCount) || 1);
      var dayNum = String(displayDay).padStart(2, '0');
      ctx.fillStyle = theme.sec;
      ctx.font = '500 28px ' + SANS_STACK;
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'left';
      ctx.fillText(getDateHeader(targetDate), PAD, 114);
      ctx.textAlign = 'right';
      ctx.fillText('DAY ' + dayNum, W - PAD, 114);

      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(PAD, 142);
      ctx.lineTo(W - PAD, 142);
      ctx.stroke();

      // 2. Hero (~32%)
      ctx.textAlign = 'left';
      ctx.fillStyle = theme.sec;
      ctx.font = '500 26px ' + SANS_STACK;
      ctx.fillText(isToday ? '今日摄入热量' : '当日摄入热量', PAD, 194);

      var kcalStr = formatNumber(totals.kcal);
      ctx.fillStyle = theme.text;
      ctx.font = '400 172px ' + SERIF_STACK;
      ctx.fillText(kcalStr, PAD - 4, 356);
      var kcalWidth = ctx.measureText(kcalStr).width;

      ctx.fillStyle = theme.sec;
      ctx.font = '500 40px ' + SANS_STACK;
      ctx.fillText('kcal', PAD + kcalWidth + 16, 354);

      var kcalTarget = Number(profile.kcalTarget) || 1750;
      var kcalDiff = Math.round(kcalTarget - totals.kcal);
      var kcalSub = kcalDiff >= 0
        ? '目标 ' + formatNumber(kcalTarget) + '  ·  还剩 ' + formatNumber(kcalDiff)
        : '目标 ' + formatNumber(kcalTarget) + '  ·  超出 ' + formatNumber(Math.abs(kcalDiff));

      ctx.fillStyle = theme.sec;
      ctx.font = '400 30px ' + SANS_STACK;
      ctx.fillText(kcalSub, PAD, 408);

      drawProgressBar(ctx, PAD, 430, CW, 20, totals.kcal / kcalTarget, theme.track, theme.kcalBar);

      // Protein block
      ctx.fillStyle = theme.sec;
      ctx.font = '500 26px ' + SANS_STACK;
      ctx.fillText(isToday ? '今日蛋白质' : '当日蛋白质', PAD, 502);

      var protVal = Math.round(totals.protein);
      var protStr = String(protVal);
      ctx.fillStyle = theme.protBar;
      ctx.font = '400 128px ' + SERIF_STACK;
      ctx.fillText(protStr, PAD - 2, 622);
      var protWidth = ctx.measureText(protStr).width;

      ctx.font = '500 40px ' + SANS_STACK;
      ctx.fillText('g', PAD + protWidth + 12, 620);

      var protTarget = Number(profile.proteinTarget) || 125;
      var protPct = Math.round((totals.protein / protTarget) * 100);
      var protSub = '目标 ' + Math.round(protTarget) + 'g  ·  已达 ' + protPct + '%';
      ctx.fillStyle = theme.sec;
      ctx.font = '400 30px ' + SANS_STACK;
      ctx.fillText(protSub, PAD, 668);

      drawProgressBar(ctx, PAD, 688, CW, 20, totals.protein / protTarget, theme.track, theme.protBar);

      // Divider below Hero
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(PAD, 742);
      ctx.lineTo(W - PAD, 742);
      ctx.stroke();

      // 3. Menu (~38%)
      var cursorY = 790;
      var menuMaxY = 1326;
      var mealsOrder = ['breakfast', 'lunch', 'dinner', 'snack'];
      var renderedRows = 0;
      var maxDishRows = 10;
      var hiddenCount = 0;

      // Count total entries first
      var nonEmptyMeals = [];
      mealsOrder.forEach(function (mId) {
        var mData = totals.byMeal[mId];
        if (mData && mData.items.length > 0) {
          nonEmptyMeals.push(mData);
        }
      });

      if (nonEmptyMeals.length === 0) {
        ctx.fillStyle = theme.muted;
        ctx.font = '400 36px ' + SANS_STACK;
        ctx.textAlign = 'center';
        ctx.fillText('今日托盘暂无菜品', W / 2, 1020);
        ctx.textAlign = 'left';
      } else {
        for (var g = 0; g < nonEmptyMeals.length; g++) {
          var meal = nonEmptyMeals[g];
          var remainingRows = maxDishRows - renderedRows;
          if (remainingRows <= 0 || cursorY + 46 > menuMaxY) {
            hiddenCount += meal.items.length;
            continue;
          }

          // Meal group header
          ctx.fillStyle = theme.sec;
          ctx.font = '600 28px ' + SANS_STACK;
          ctx.textAlign = 'left';
          ctx.fillText(meal.label, PAD, cursorY);

          ctx.textAlign = 'right';
          ctx.fillText(meal.kcal + ' kcal', W - PAD, cursorY);
          cursorY += 46;

          for (var i = 0; i < meal.items.length; i++) {
            if (renderedRows >= maxDishRows || cursorY + 34 > menuMaxY) {
              hiddenCount += (meal.items.length - i);
              break;
            }

            var item = meal.items[i];
            var dish = item.stats.dish;
            var dotColor = theme.dots[dish.tag] || theme.dots.neutral;

            // Dot
            ctx.fillStyle = dotColor;
            ctx.beginPath();
            ctx.arc(PAD + 8, cursorY - 12, 6.5, 0, Math.PI * 2);
            ctx.fill();

            // Right side kcal
            var rightText = item.stats.kcal + ' kcal';
            ctx.font = '500 36px ' + SANS_STACK;
            ctx.fillStyle = theme.text;
            ctx.textAlign = 'right';
            ctx.fillText(rightText, W - PAD, cursorY);
            var rightW = ctx.measureText(rightText).width;

            // Left side dish name + qty (+ rinse)
            var leftLabel = dish.name + '  ' + formatQty(item.entry.qty) + (item.stats.rinsedApplied ? ' · 过水' : '');
            var leftX = PAD + 28;
            var maxLeftW = CW - 28 - rightW - 110;
            ctx.textAlign = 'left';
            ctx.font = '400 36px ' + SANS_STACK;
            var shownLeft = truncateText(ctx, leftLabel, maxLeftW);
            ctx.fillStyle = theme.text;
            ctx.fillText(shownLeft, leftX, cursorY);
            var leftW = ctx.measureText(shownLeft).width;

            // Dotted leader
            var leaderStart = leftX + leftW + 18;
            var leaderEnd = W - PAD - rightW - 18;
            if (leaderEnd - leaderStart > 28) {
              ctx.fillStyle = theme.muted;
              ctx.font = '400 30px ' + SANS_STACK;
              var dotUnit = '· ';
              var unitW = ctx.measureText(dotUnit).width;
              var dotsCount = Math.floor((leaderEnd - leaderStart) / unitW);
              if (dotsCount > 0) {
                var leaderStr = new Array(dotsCount + 1).join(dotUnit).trim();
                ctx.fillText(leaderStr, leaderStart, cursorY - 2);
              }
            }

            cursorY += 46;
            renderedRows += 1;
          }

          cursorY += 12;
        }

        if (hiddenCount > 0) {
          ctx.fillStyle = theme.muted;
          ctx.font = '400 30px ' + SANS_STACK;
          ctx.textAlign = 'left';
          ctx.fillText('+' + hiddenCount + ' 道其余菜品已折叠汇总于总计', PAD + 28, Math.min(cursorY + 6, menuMaxY + 12));
        }
      }

      // 4. Total (~10%)
      var totalTopY = 1356;
      ctx.save();
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 2.5;
      ctx.setLineDash([10, 10]);
      ctx.beginPath();
      ctx.moveTo(PAD, totalTopY);
      ctx.lineTo(W - PAD, totalTopY);
      ctx.stroke();
      ctx.restore();

      ctx.textAlign = 'left';
      ctx.fillStyle = theme.muted;
      ctx.font = '600 24px ' + SANS_STACK;
      ctx.fillText('TOTAL', PAD, totalTopY + 46);

      ctx.fillStyle = theme.sec;
      ctx.font = '400 30px ' + SANS_STACK;
      ctx.fillText('碳水 ' + Math.round(totals.carbs) + 'g  ·  脂肪 ' + Math.round(totals.fat) + 'g', PAD, totalTopY + 90);

      ctx.fillStyle = theme.muted;
      ctx.font = '400 24px ' + SANS_STACK;
      ctx.fillText('营养数值为食堂熟重估算，仅供参考', PAD, totalTopY + 132);

      // Right total cost or count
      ctx.textAlign = 'right';
      var rightWidthUsed = 0;
      if (prefs.showCost !== false) {
        var priceText = '¥' + formatPrice(totals.cost);
        ctx.fillStyle = theme.text;
        ctx.font = '400 84px ' + SERIF_STACK;
        ctx.fillText(priceText, W - PAD, totalTopY + 114);
        var priceW = ctx.measureText(priceText).width;

        var costPrefix = isToday ? '今日约' : '当日约';
        ctx.fillStyle = theme.sec;
        ctx.font = '400 28px ' + SANS_STACK;
        var prefixW = ctx.measureText(costPrefix).width;
        ctx.fillText(costPrefix, W - PAD - priceW - 14, totalTopY + 108);
        rightWidthUsed = priceW + 14 + prefixW;
      } else {
        var countText = totals.count + ' 道菜';
        ctx.fillStyle = theme.text;
        ctx.font = '400 68px ' + SERIF_STACK;
        ctx.fillText(countText, W - PAD, totalTopY + 110);
        rightWidthUsed = ctx.measureText(countText).width;
      }

      // Stamp when protein target met
      if (totals.protein >= protTarget && totals.count > 0) {
        var stampX = Math.min(648, W - PAD - rightWidthUsed - 95);
        if (stampX >= 560) {
          drawStamp(ctx, stampX, totalTopY + 78, theme.stamp);
        } else {
          drawStamp(ctx, 1050, 568, theme.stamp);
        }
      }

      // 5. Footer (~6%)
      ctx.strokeStyle = theme.line;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(PAD, 1528);
      ctx.lineTo(W - PAD, 1528);
      ctx.stroke();

      ctx.fillStyle = theme.muted;
      var brandFooterText = '盘算 PANSUAN  ·  小红书搜「盘算」';
      ctx.font = '400 26px ' + SANS_STACK;
      var brandW = ctx.measureText(brandFooterText).width;

      var rawSite = (prefs.siteUrl || 'ziweizhou1002.github.io/pansuan').trim();
      var availSiteW = CW - brandW - 36;
      var siteFontSize = 26;
      while (siteFontSize > 18) {
        ctx.font = '400 ' + siteFontSize + 'px ' + SANS_STACK;
        if (ctx.measureText(rawSite).width <= availSiteW) break;
        siteFontSize -= 1;
      }

      ctx.font = '400 ' + siteFontSize + 'px ' + SANS_STACK;
      if (ctx.measureText(rawSite).width <= availSiteW) {
        ctx.font = '400 26px ' + SANS_STACK;
        ctx.textAlign = 'left';
        ctx.fillText(brandFooterText, PAD, 1582);

        ctx.font = '400 ' + siteFontSize + 'px ' + SANS_STACK;
        ctx.textAlign = 'right';
        ctx.fillText(rawSite, W - PAD, 1582);
      } else {
        ctx.font = '400 24px ' + SANS_STACK;
        ctx.textAlign = 'left';
        ctx.fillText(brandFooterText, PAD, 1564);

        var line2Size = 24;
        while (line2Size > 14) {
          ctx.font = '400 ' + line2Size + 'px ' + SANS_STACK;
          if (ctx.measureText(rawSite).width <= CW) break;
          line2Size -= 1;
        }
        ctx.fillText(rawSite, PAD, 1600);
      }

      return canvas.toDataURL('image/png');
    });
  }

  global.PANSUAN_CARD = {
    renderReceiptCard: renderReceiptCard
  };
})(window);
