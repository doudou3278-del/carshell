(function(){
// All board geometry is in physical millimetres, converted to logical pixels only here.
// pixelRatio is used for the canvas backing buffer, never for physical calibration.
var DEFAULT_COLORS = { minor: '#13251d', major: '#214433', guides: '#00ff66', wheels: '#ffffff', reference: '#ffc66d' }
function normalizeColors(input) {
  var result = {}
  Object.keys(DEFAULT_COLORS).forEach(function(key) {
    var value = input && input[key]
    result[key] = typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : DEFAULT_COLORS[key]
  })
  return result
}
var LIMITS = {
  wheelbase: [50, 300], frontTrack: [30, 250], rearTrack: [30, 250],
  frontToe: [-5, 5], rearToe: [-10, 10], frontCamber: [-20, 20], rearCamber: [-20, 20], caster: [0, 25],
  frontRide: [0, 15], rearRide: [0, 15], gyro: [0, 100], steer: [0, 75]
}
var FILL = { frontCamber: 0, rearCamber: 0, caster: 0, frontRide: 0, rearRide: 0, gyro: 0, steer: 60 }
function validate(values) {
  var result = {}
  var keys = Object.keys(LIMITS)
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]
    var raw = values[key]
    // Older saved dimensions predate camber; retain them and default only the new fields.
    if (raw === undefined && key in FILL) raw = FILL[key]
    var value = Number(raw)
    if (raw === null || String(raw).trim() === '' || !isFinite(value) || value < LIMITS[key][0] || value > LIMITS[key][1]) return null
    result[key] = Math.round(value * 10) / 10
  }
  return result
}
function calibration(pxX, pxY) {
  if (!isFinite(pxX) || !isFinite(pxY) || pxX < 80 || pxY < 80 || pxX > 600 || pxY > 600) return null
  return { x: pxX / 50, y: pxY / 50 }
}
function viewportKey(device, window) {
  return [device.model || 'unknown', device.system || '', window.pixelRatio,
    window.screenWidth, window.screenHeight, window.windowWidth, window.windowHeight].join('|')
}
function geometry(width, height, scale, values) {
  return {
    centerX: width / 2, centerY: height / 2,
    wheelbasePx: values.wheelbase * scale.y,
    frontTrackPx: values.frontTrack * scale.x,
    rearTrackPx: values.rearTrack * scale.x,
    widthMm: width / scale.x, heightMm: height / scale.y,
    fits: (Math.max(values.frontTrack, values.rearTrack) + 30) * scale.x <= width &&
      (values.wheelbase + 50) * scale.y <= height
  }
}
function draw(ctx, width, height, scale, values, calibrated, reference, steering, transparentBackground, lineColors, extra) {
  extra = extra || {}
  var tireW = extra.tire && extra.tire.w > 0 ? extra.tire.w : 8, tireD = extra.tire && extra.tire.d > 0 ? extra.tire.d : 24
  var hw = tireW / 2, hd = tireD / 2, focus = extra.focus || ''
  var colors = normalizeColors(lineColors)
  var g = geometry(width, height, scale, values)
  var cx = g.centerX, cy = g.centerY, sx = scale.x, sy = scale.y
  var hits = g.hits = []
  function hit(k, x1, y1, x2, y2) { hits.push({ k: k, x1: Math.min(x1, x2), y1: Math.min(y1, y2), x2: Math.max(x1, x2), y2: Math.max(y1, y2) }) }
  var ACC = '#00ff66', AMB = '#ffc66d', DIM = 'rgba(200,255,217,.55)', FONT = '-apple-system,BlinkMacSystemFont,"PingFang SC","Microsoft YaHei",sans-serif'
  var X = function(mm) { return cx + mm * sx }, Y = function(mm) { return cy + mm * sy }
  if (transparentBackground) ctx.clearRect(0, 0, width, height)
  else {
    ctx.fillStyle = '#070a09'; ctx.fillRect(0, 0, width, height)
    var vg = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(width, height) * .7)
    vg.addColorStop(0, 'rgba(0,255,102,.045)'); vg.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = vg; ctx.fillRect(0, 0, width, height)
  }
  function line(x1, y1, x2, y2, color, weight) {
    ctx.beginPath(); ctx.strokeStyle = color; ctx.lineWidth = weight || 1
    ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke()
  }
  function text(value, x, y, color, align, size, weight) {
    ctx.font = (weight || 400) + ' ' + (size || 11) + 'px ' + FONT; ctx.fillStyle = color || '#7d8f82'
    ctx.textAlign = align || 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillText(value, x, y)
  }
  function pill(value, x, y, color, on) {
    ctx.font = (on ? 600 : 500) + ' ' + (on ? 13 : 11) + 'px ' + FONT
    var w = ctx.measureText(value).width + (on ? 16 : 12), h = on ? 22 : 18
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(x - w / 2, y - h / 2, w, h, h / 2); else ctx.rect(x - w / 2, y - h / 2, w, h)
    ctx.fillStyle = on ? color : 'rgba(7,10,9,.82)'; ctx.fill()
    if (!on) { ctx.strokeStyle = 'rgba(255,255,255,.1)'; ctx.lineWidth = 1; ctx.stroke() }
    ctx.fillStyle = on ? '#000' : color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(value, x, y + .5); ctx.textBaseline = 'alphabetic'
  }
  function glow(on, color, fn) { ctx.save(); if (on) { ctx.shadowColor = color; ctx.shadowBlur = 12 } fn(); ctx.restore() }
  // Grid: 1 mm minor, 10 mm major, batched into two strokes.
  var labels = []
  ;[false, true].forEach(function(major) {
    ctx.beginPath(); ctx.strokeStyle = major ? colors.major : colors.minor; ctx.lineWidth = major ? 1 : 0.5
    if (!major && sx < 2.2) return
    for (var mmX = Math.ceil(-cx / sx); mmX <= (width - cx) / sx; mmX++) {
      if ((mmX % 10 === 0) !== major) continue
      var x = cx + mmX * sx; ctx.moveTo(x, 0); ctx.lineTo(x, height)
      if (major && x > 28 && x < width - 28 && mmX && mmX % (10 * sx < 26 ? 20 : 10) === 0) labels.push([String(mmX / 10), x + 3, height - 8])
    }
    for (var mmY = Math.ceil(-cy / sy); mmY <= (height - cy) / sy; mmY++) {
      if ((mmY % 10 === 0) !== major) continue
      var y = cy + mmY * sy; ctx.moveTo(0, y); ctx.lineTo(width, y)
    }
    ctx.stroke()
  })
  labels.forEach(function(l) { text(l[0], l[1], l[2], '#3d5446', 'left', 10) })
  text('cm', 8, height - 8, '#3d5446', 'left', 10)
  ctx.setLineDash([2, 6]); line(cx, 0, cx, height, 'rgba(0,255,102,.22)'); ctx.setLineDash([])
  var fy = -values.wheelbase / 2, ry = values.wheelbase / 2
  var fx = values.frontTrack / 2, rx = values.rearTrack / 2

  // ----- shell silhouette (under the wheels) -----
  var sh = extra.shell
  if (sh && sh.wb > 0) {
    var aF = (sh.ft > 0 ? sh.ft : values.frontTrack) / 2, aR = (sh.rt > 0 ? sh.rt : values.rearTrack) / 2
    var sfy = -sh.wb / 2, sry = sh.wb / 2
    var len = sh.len > sh.wb + 20 ? sh.len : sh.wb + 2.4 * tireD + 20
    var over = len - sh.wb, nose = sfy - over * .52, tail = sry + over * .48
    var wF = aF + hw + 2.5, wR = aR + hw + 2.5, waist = Math.min(wF, wR) - 2.2, arch = hd + 4
    // Right half, nose → tail; mirrored for the left.
    var half = [[0, nose], [wF * .55, nose + .6], [wF - 3, nose + over * .16], [wF - 1.2, sfy - arch - 1],
      [wF, sfy - arch * .55], [wF, sfy + arch * .55], [wF - 1.2, sfy + arch + 1], [waist, sfy + arch + 8],
      [waist, sry - arch - 8], [wR - 1.2, sry - arch - 1], [wR, sry - arch * .55], [wR, sry + arch * .55],
      [wR - 1.2, sry + arch + 1], [wR - 2.5, tail - 4], [wR * .6, tail], [0, tail]]
    var pts = half.concat(half.slice(1, -1).reverse().map(function(p) { return [-p[0], p[1]] }))
    ctx.beginPath()
    pts.forEach(function(p, i) {
      var q = pts[(i + 1) % pts.length], mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2
      if (!i) ctx.moveTo(X(mx), Y(my)); else ctx.quadraticCurveTo(X(p[0]), Y(p[1]), X(mx), Y(my))
    })
    var p0 = pts[0], p1 = pts[1]; ctx.quadraticCurveTo(X(p0[0]), Y(p0[1]), X((p0[0] + p1[0]) / 2), Y((p0[1] + p1[1]) / 2))
    ctx.closePath()
    var sg = ctx.createLinearGradient(0, Y(nose), 0, Y(tail))
    sg.addColorStop(0, 'rgba(255,198,109,.13)'); sg.addColorStop(1, 'rgba(255,198,109,.04)')
    ctx.fillStyle = sg; ctx.fill(); ctx.strokeStyle = 'rgba(255,198,109,.8)'; ctx.lineWidth = 1.3; ctx.stroke()
    // Greenhouse + windscreen hint.
    var gw = waist * .68, gt = sfy + sh.wb * .22, gb = sry - sh.wb * .12
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(X(-gw), Y(gt), gw * 2 * sx, (gb - gt) * sy, 6 * sx); else ctx.rect(X(-gw), Y(gt), gw * 2 * sx, (gb - gt) * sy)
    ctx.strokeStyle = 'rgba(255,198,109,.28)'; ctx.lineWidth = 1; ctx.stroke()
    line(X(-gw * .9), Y(gt + 9), X(gw * .9), Y(gt + 9), 'rgba(255,198,109,.22)', 1)
    // Arch openings: corner brackets + centre mark + per-side offset tag.
    ;[[sfy, aF, fx], [sry, aR, rx]].forEach(function(t) {
      ;[-1, 1].forEach(function(side) {
        var ax = side * t[1], ay = t[0], bw = hw + 2.5, bh = hd + 2.5, k = Math.min(4, bh * .45)
        ctx.strokeStyle = AMB; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.beginPath()
        ;[[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(function(c) {
          var px = ax + c[0] * bw, py = ay + c[1] * bh
          ctx.moveTo(X(px - c[0] * k), Y(py)); ctx.lineTo(X(px), Y(py)); ctx.lineTo(X(px), Y(py - c[1] * k))
        })
        ctx.stroke(); ctx.lineCap = 'butt'
        line(X(ax) - 3, Y(ay), X(ax) + 3, Y(ay), AMB, 1); line(X(ax), Y(ay) - 3, X(ax), Y(ay) + 3, AMB, 1)
        var d = Math.round((t[2] - t[1]) * 10) / 10, ok = Math.abs(d) <= .5
        var tx = X(ax + side * (bw + 3)) + side * 22, tyy = Y(ay)
        if (tx > 24 && tx < width - 24) pill(ok ? '✓ 对正' : (d > 0 ? '凸 ' : '缩 ') + Math.abs(d) + 'mm', tx, tyy, ok ? ACC : AMB, false)
      })
    })
    if (Math.abs(sh.wb - values.wheelbase) > 1) {
      var dw = Math.round((values.wheelbase - sh.wb) * 10) / 10
      pill('车壳轴距 ' + sh.wb + ' · 底盘' + (dw > 0 ? '长 ' : '短 ') + Math.abs(dw) + 'mm', cx, Math.min(height - 22, Y(tail) + 16), AMB, false)
    }
  }

  // ----- axle lines & dimension lines -----
  function dimH(y, half, label, on) {
    var col = on ? ACC : 'rgba(0,255,102,.45)'
    glow(on, ACC, function() {
      line(X(-half), Y(y), X(half), Y(y), col, on ? 2 : 1)
      ;[-1, 1].forEach(function(s) { line(X(s * half), Y(y) - 5, X(s * half), Y(y) + 5, col, on ? 2 : 1) })
    })
    pill(label, cx, Y(y), on ? ACC : DIM, on)
    hit(label.indexOf('前') === 0 ? 'frontTrack' : 'rearTrack', X(-half) + 14, Y(y) - 16, X(half) - 14, Y(y) + 16)
  }
  var ft = values.frontTrack, rt = values.rearTrack
  dimH(fy, fx, '前轮距 ' + ft, focus === 'frontTrack')
  dimH(ry, rx, '后轮距 ' + rt, focus === 'rearTrack')
  // Wheelbase: dimension line just outside the wider axle on the right.
  var wbX = Math.max(fx, rx) + hw + 9, wOn = focus === 'wheelbase', wc = wOn ? ACC : 'rgba(0,255,102,.45)'
  if (X(wbX) > width - 30) wbX = (width - 30 - cx) / sx
  glow(wOn, ACC, function() {
    line(X(wbX), Y(fy), X(wbX), Y(ry), wc, wOn ? 2 : 1)
    ;[fy, ry].forEach(function(y) { line(X(wbX) - 5, Y(y), X(wbX) + 5, Y(y), wc, wOn ? 2 : 1) })
  })
  hit('wheelbase', X(wbX) - 18, Y(fy) + 6, X(wbX) + 18, Y(ry) - 6)
  ctx.save(); ctx.translate(X(wbX), cy); ctx.rotate(-Math.PI / 2); pill('轴距 ' + values.wheelbase, 0, 0, wOn ? ACC : DIM, wOn); ctx.restore()

  // ----- wheels -----
  function wheel(front, side) {
    var xx = side * (front ? fx : rx), yy = front ? fy : ry
    var toe = front ? values.frontToe : values.rearToe, a = toe * side * Math.PI / 180
    var on = focus === (front ? 'frontToe' : 'rearToe')
    hit(front ? 'frontToe' : 'rearToe', X(xx - hw) - 10, Y(yy - hd) - 8, X(xx + hw) + 10, Y(yy + hd) + 8)
    var P = function(u, v) { return [X(xx + u * Math.cos(a) + v * Math.sin(a)), Y(yy - u * Math.sin(a) + v * Math.cos(a))] }
    // Straight-ahead reference + angle wedge when toe is focused.
    if (on || Math.abs(toe) >= .1) {
      ctx.setLineDash([3, 4]); line(X(xx), Y(yy - hd - 9), X(xx), Y(yy + hd + 9), on ? 'rgba(255,255,255,.5)' : 'rgba(255,255,255,.16)', 1); ctx.setLineDash([])
    }
    if (on && Math.abs(toe) >= .1) {
      var r0 = (hd + 7) * Math.min(sx, sy)
      ctx.beginPath(); ctx.moveTo(X(xx), Y(yy)); ctx.arc(X(xx), Y(yy), r0, -Math.PI / 2, -Math.PI / 2 - a, a > 0); ctx.closePath()
      ctx.fillStyle = 'rgba(0,255,102,.18)'; ctx.fill()
    }
    var r = Math.min(hw, 2.2)
    ctx.save()
    ctx.translate(X(xx), Y(yy)); ctx.scale(sx, sy); ctx.rotate(-a)
    ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-hw, -hd, tireW, tireD, r); else ctx.rect(-hw, -hd, tireW, tireD)
    var tg = ctx.createLinearGradient(-hw, 0, hw, 0)
    tg.addColorStop(0, '#1a201d'); tg.addColorStop(.5, on ? '#23412f' : '#28302c'); tg.addColorStop(1, '#1a201d')
    ctx.fillStyle = tg; ctx.fill()
    ctx.lineWidth = (on ? 2.2 : 1.4) / Math.min(sx, sy); ctx.strokeStyle = on ? ACC : '#e9f1eb'
    if (on) { ctx.shadowColor = ACC; ctx.shadowBlur = 10 }
    ctx.stroke(); ctx.shadowBlur = 0
    ctx.beginPath(); ctx.lineWidth = .6 / Math.min(sx, sy); ctx.strokeStyle = 'rgba(255,255,255,.18)'
    for (var t = -hd + 3; t < hd - 1; t += 3) { ctx.moveTo(-hw + 1.2, t); ctx.lineTo(hw - 1.2, t) }
    ctx.stroke()
    ctx.restore()
    // Heading needle through the tyre.
    var n1 = P(0, -hd - 6), n2 = P(0, hd + 6)
    line(n1[0], n1[1], n2[0], n2[1], on ? ACC : 'rgba(0,255,102,.7)', on ? 2 : 1.3)
    ctx.beginPath(); ctx.fillStyle = on ? ACC : '#9fdcb4'; ctx.arc(X(xx), Y(yy), 2.2, 0, Math.PI * 2); ctx.fill()
    if (on) {
      var lab = (toe > 0 ? '+' : '') + toe + '°', ly = Y(yy - hd) - 16
      pill(lab, X(xx), ly, ACC, true)
    }
  }
  ;[true, false].forEach(function(front) { wheel(front, -1); wheel(front, 1) })

  // ----- camber end views (between the wheels, just inside each axle) -----
  // On a phone there is no room for all three little diagrams: show only the one being adjusted.
  var small = values.wheelbase * sy < 320
  ;[true, false].forEach(function(front) {
    var camber = Number(front ? values.frontCamber : values.rearCamber) || 0, on = focus === (front ? 'frontCamber' : 'rearCamber')
    if (!on && (!camber || small)) return
    var yy = (front ? fy : ry) + (front ? 1 : -1) * Math.min(28, values.wheelbase / 4.2)
    var gap = Math.min(16, (front ? fx : rx) * .42), ground = yy + hd * .55
    var col = on ? ACC : 'rgba(200,255,217,.5)'
    hit(front ? 'frontCamber' : 'rearCamber', X(-gap - hw - 6), Y(ground - hd * 1.2) - 4, X(gap + hw + 6), Y(ground) + 18)
    line(X(-gap - hw - 5), Y(ground), X(gap + hw + 5), Y(ground), 'rgba(255,255,255,.2)', 1)
    ;[-1, 1].forEach(function(side) {
      var ang = side * camber * Math.PI / 180, h = hd * .55 * 2
      ctx.save(); ctx.translate(X(side * gap), Y(ground)); ctx.scale(sx, sy); ctx.rotate(ang)
      ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(-hw * .8, -h, hw * 1.6, h, 1.5); else ctx.rect(-hw * .8, -h, hw * 1.6, h)
      ctx.fillStyle = on ? 'rgba(0,255,102,.16)' : 'rgba(255,255,255,.05)'; ctx.fill()
      ctx.lineWidth = (on ? 1.8 : 1.1) / Math.min(sx, sy); ctx.strokeStyle = col; ctx.stroke(); ctx.restore()
      ctx.setLineDash([2, 3]); line(X(side * gap), Y(ground), X(side * gap), Y(ground - h - 2), 'rgba(255,255,255,.22)', 1); ctx.setLineDash([])
    })
    text((front ? '前' : '后') + '外倾 ' + (camber > 0 ? '+' : '') + camber + '°', cx, Y(ground) + 14, col, 'center', on ? 12 : 10, on ? 600 : 400)
  })

  // ----- caster side view (centre) -----
  var cas = Number(values.caster) || 0
  if ((cas && !small) || focus === 'caster') {
    var on = focus === 'caster', col = on ? ACC : 'rgba(200,255,217,.5)', R = Math.min(9, values.wheelbase / 10) * Math.min(sx, sy)
    var ccx = cx, ccy = cy - 6
    hit('caster', ccx - R * 2, ccy - R * 2, ccx + R * 2, ccy + R + 18)
    ctx.beginPath(); ctx.arc(ccx, ccy, R, 0, Math.PI * 2); ctx.strokeStyle = col; ctx.lineWidth = on ? 1.8 : 1; ctx.stroke()
    line(ccx - R * 1.6, ccy + R, ccx + R * 1.6, ccy + R, 'rgba(255,255,255,.2)', 1)
    ctx.setLineDash([2, 3]); line(ccx, ccy + R, ccx, ccy - R * 1.9, 'rgba(255,255,255,.25)', 1); ctx.setLineDash([])
    var ca = cas * Math.PI / 180
    glow(on, ACC, function() { line(ccx - Math.sin(ca) * R * -0.4, ccy + R * 1.05, ccx + Math.sin(ca) * R * 2.2, ccy - Math.cos(ca) * R * 2, col, on ? 2.2 : 1.4) })
    text('主销后倾 ' + cas + '°', ccx, ccy + R + 15, col, 'center', on ? 12 : 10, on ? 600 : 400)
    text('← 车头', ccx - R * 1.6, ccy - R * 1.2, 'rgba(200,255,217,.35)', 'left', 9)
  }
  if (!sh) text('点线条或车轮可以直接调', width - 10, height - 22, 'rgba(200,255,217,.4)', 'right', 11)
  text('车头 ↑', cx + 8, 18, 'rgba(0,255,102,.6)', 'left', 11, 500)
  if (reference) {
    var rx0 = 40, ry0 = 64
    line(rx0, ry0, rx0 + reference.x, ry0, colors.reference, 1)
    line(rx0, ry0, rx0, ry0 + reference.y, colors.reference, 1)
  }
  return g
}
window.SetupBoard = { defaultColors: DEFAULT_COLORS, normalizeColors: normalizeColors, validate: validate, calibration: calibration, viewportKey: viewportKey, geometry: geometry, draw: draw }

})();
