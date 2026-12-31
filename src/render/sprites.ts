import {
  EnemyInstance,
  PALETTE,
  Pickup,
  PlayerState,
  Projectile,
  SlashArc,
  Vec2,
  WeaponId,
} from '../types';

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function drawGroundShadow(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  alpha = 0.45,
): void {
  ctx.save();
  ctx.fillStyle = `rgba(6, 4, 4, ${alpha})`;
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function getWeaponSwingOffset(player: PlayerState): number {
  const dir = player.comboIndex === 1 ? -1 : 1;
  if (player.attackState === 'windup') {
    return -1.25 * dir;
  }
  if (player.attackState === 'active') {
    const progress =
      player.attackDuration > 0
        ? clamp(1 - player.attackTimer / player.attackDuration, 0, 1)
        : 0.5;
    return (-1.15 + progress * 2.45) * dir;
  }
  if (player.attackState === 'recover') {
    return 1.25 * dir;
  }
  return -0.58;
}

function drawMetallicGlintBand(
  ctx: CanvasRenderingContext2D,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
  time: number,
  speed: number,
  phase: number,
  tintColor: string,
  intensity = 0.55,
): void {
  const span = Math.max(1, maxX - minX);
  const h = Math.max(1, maxY - minY);
  const cycle = (((time * speed + phase) % 1) + 1) % 1;
  const sweep = -0.35 + cycle * 1.7;
  const cx = minX + span * sweep;
  const bandW = Math.max(6, span * 0.22);
  const slant = h * 0.45;

  ctx.save();
  ctx.globalCompositeOperation = 'lighter';

  const grad = ctx.createLinearGradient(cx - bandW, minY, cx + bandW, maxY);
  grad.addColorStop(0, 'rgba(244, 237, 226, 0)');
  grad.addColorStop(0.36, tintColor);
  grad.addColorStop(0.5, PALETTE.ivory);
  grad.addColorStop(0.64, tintColor);
  grad.addColorStop(1, 'rgba(244, 237, 226, 0)');

  ctx.globalAlpha = intensity;
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(cx - bandW + slant, minY - 4);
  ctx.lineTo(cx + bandW + slant, minY - 4);
  ctx.lineTo(cx + bandW - slant, maxY + 4);
  ctx.lineTo(cx - bandW - slant, maxY + 4);
  ctx.closePath();
  ctx.fill();

  ctx.globalAlpha = Math.min(1, intensity * 1.15);
  ctx.strokeStyle = PALETTE.ivory;
  ctx.lineWidth = 1.15;
  ctx.beginPath();
  ctx.moveTo(cx + slant * 0.72, minY - 2);
  ctx.lineTo(cx - slant * 0.72, maxY + 2);
  ctx.stroke();

  ctx.restore();
}

function drawHeroWeapon(
  ctx: CanvasRenderingContext2D,
  weaponId: WeaponId,
  swingAngle: number,
  isGuaranteedCrit: boolean,
  time: number,
): void {
  ctx.save();
  ctx.rotate(swingAngle);

  const glowColor = isGuaranteedCrit
    ? PALETTE.gold
    : weaponId === 'daggers'
      ? PALETTE.volt
      : weaponId === 'scythe'
        ? PALETTE.ember
        : PALETTE.crimson;

  if (weaponId === 'katana') {
    // Wrapped hilt & gilded tsuba guard with specular catch
    ctx.fillStyle = '#2B1D1B';
    ctx.fillRect(6, -2.5, 10, 5);
    const guardGrad = ctx.createLinearGradient(15, -6, 18.2, 6);
    guardGrad.addColorStop(0, PALETTE.emberHot);
    guardGrad.addColorStop(0.45, PALETTE.gold);
    guardGrad.addColorStop(1, '#7A4712');
    ctx.fillStyle = guardGrad;
    ctx.fillRect(15, -6, 3.4, 12);

    // Curved forged-steel odachi blade path
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(18, -2.4);
    ctx.quadraticCurveTo(36, -4.5, 52, -0.5);
    ctx.lineTo(48, 3.2);
    ctx.quadraticCurveTo(34, 0.8, 18, 2.2);
    ctx.closePath();

    // Brushed steel two-tone fuller gradient (dark spine -> bright honed edge)
    const bladeGrad = ctx.createLinearGradient(18, 3.2, 52, -4.2);
    bladeGrad.addColorStop(0, '#5A524E');
    bladeGrad.addColorStop(0.32, '#B6ABA2');
    bladeGrad.addColorStop(0.68, PALETTE.ivory);
    bladeGrad.addColorStop(1, '#D8CFC4');
    ctx.fillStyle = bladeGrad;
    ctx.fill();

    // Clip to blade for animated brushed-steel diagonal metallic sheen
    ctx.clip();
    // Subtle dark spine bevel
    ctx.strokeStyle = 'rgba(18, 14, 14, 0.45)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(18, 1.8);
    ctx.quadraticCurveTo(34, 0.5, 48, 2.6);
    ctx.stroke();

    drawMetallicGlintBand(
      ctx,
      18,
      53,
      -5,
      4,
      time,
      isGuaranteedCrit ? 1.15 : 0.62,
      0.15,
      isGuaranteedCrit ? PALETTE.gold : PALETTE.emberHot,
      isGuaranteedCrit ? 0.78 : 0.58,
    );
    ctx.restore();

    // Glowing bloodmoon cutting edge
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(18, -2.3);
    ctx.quadraticCurveTo(36, -4.6, 52, -0.5);
    ctx.stroke();
  } else if (weaponId === 'daggers') {
    // Twin curved Gale Twinblades (main hand + off hand)
    for (const side of [-1, 1]) {
      ctx.save();
      ctx.translate(7, side * 12);
      ctx.rotate(side * 0.25);

      ctx.fillStyle = '#1D2226';
      ctx.fillRect(-5, -2, 8, 4);
      const guardGrad = ctx.createLinearGradient(2, -4, 4.5, 4);
      guardGrad.addColorStop(0, PALETTE.emberHot);
      guardGrad.addColorStop(0.5, PALETTE.gold);
      guardGrad.addColorStop(1, '#7A4712');
      ctx.fillStyle = guardGrad;
      ctx.fillRect(2, -4, 2.6, 8);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(4, -2.2);
      ctx.quadraticCurveTo(18, -4.2 * side, 29, 0);
      ctx.quadraticCurveTo(17, 2.4 * side, 4, 2.2);
      ctx.closePath();

      const dagGrad = ctx.createLinearGradient(4, -4, 29, 4);
      dagGrad.addColorStop(0, '#4E5B62');
      dagGrad.addColorStop(0.45, '#BBD0D6');
      dagGrad.addColorStop(0.8, PALETTE.ivory);
      dagGrad.addColorStop(1, PALETTE.frostBright);
      ctx.fillStyle = dagGrad;
      ctx.fill();

      ctx.clip();
      drawMetallicGlintBand(
        ctx,
        4,
        30,
        -5,
        5,
        time,
        isGuaranteedCrit ? 1.3 : 0.78,
        side < 0 ? 0.1 : 0.58,
        isGuaranteedCrit ? PALETTE.gold : PALETTE.volt,
        isGuaranteedCrit ? 0.8 : 0.62,
      );
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(4, -2.2);
      ctx.quadraticCurveTo(18, -4.2 * side, 29, 0);
      ctx.quadraticCurveTo(17, 2.4 * side, 4, 2.2);
      ctx.closePath();
      ctx.strokeStyle = glowColor;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }
  } else {
    // Scorched Reaper War Scythe
    ctx.strokeStyle = '#4B362B';
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-14, 0);
    ctx.lineTo(42, 0);
    ctx.stroke();

    // Brushed bronze shaft highlight
    ctx.strokeStyle = 'rgba(255, 212, 102, 0.25)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-12, -1);
    ctx.lineTo(39, -1);
    ctx.stroke();

    // Bronze collar & counterweight spike with metallic bevel
    const spikeGrad = ctx.createLinearGradient(-22, -3, -12, 3);
    spikeGrad.addColorStop(0, PALETTE.emberHot);
    spikeGrad.addColorStop(0.5, PALETTE.forgeBronze);
    spikeGrad.addColorStop(1, '#5A3214');
    ctx.fillStyle = spikeGrad;
    ctx.beginPath();
    ctx.moveTo(-14, -3);
    ctx.lineTo(-22, 0);
    ctx.lineTo(-14, 3);
    ctx.closePath();
    ctx.fill();

    // Forged bronze head collar
    ctx.fillStyle = PALETTE.forgeBronze;
    ctx.fillRect(32, -3.5, 6, 7);

    // Massive curved volcanic scythe blade with hammered dark-steel gradient + sweeping glint
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(36, -3);
    ctx.quadraticCurveTo(50, -18, 32, -36);
    ctx.quadraticCurveTo(38, -18, 28, -2);
    ctx.closePath();

    const scytheGrad = ctx.createLinearGradient(28, -2, 48, -34);
    scytheGrad.addColorStop(0, '#261C1A');
    scytheGrad.addColorStop(0.45, '#52403A');
    scytheGrad.addColorStop(0.8, '#8E7368');
    scytheGrad.addColorStop(1, '#3A2823');
    ctx.fillStyle = scytheGrad;
    ctx.fill();

    ctx.clip();
    drawMetallicGlintBand(
      ctx,
      26,
      50,
      -37,
      -2,
      time,
      isGuaranteedCrit ? 1.05 : 0.55,
      0.32,
      isGuaranteedCrit ? PALETTE.gold : PALETTE.emberHot,
      isGuaranteedCrit ? 0.8 : 0.62,
    );
    ctx.restore();

    // Molten glowing scythe edge
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(37, -3);
    ctx.quadraticCurveTo(51, -18, 32, -36);
    ctx.stroke();

    // Molten ember pulse along spine
    const pulse = 0.65 + 0.35 * Math.sin(time * 9);
    ctx.strokeStyle = PALETTE.gold;
    ctx.globalAlpha = pulse;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(34, -4);
    ctx.quadraticCurveTo(44, -17, 33, -32);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawPlayer(
  ctx: CanvasRenderingContext2D,
  player: PlayerState,
  time: number,
  isReflection = false,
  dashHudAlpha?: number,
): void {
  if (!player.alive) return;

  const x = player.x;
  const y = player.y;

  // === UNDERGROUND CRACKLE BURROW VISUAL ===
  if (player.burrowState === 'underground') {
    ctx.save();
    ctx.translate(x, y);

    // Churning volcanic basalt fissure mound
    const pulse = 0.85 + 0.15 * Math.sin(time * 22);
    const moundGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, 28);
    moundGrad.addColorStop(0, 'rgba(255, 94, 26, 0.72)');
    moundGrad.addColorStop(0.55, 'rgba(42, 26, 22, 0.92)');
    moundGrad.addColorStop(1, 'rgba(18, 12, 12, 0)');
    ctx.fillStyle = moundGrad;
    ctx.beginPath();
    ctx.arc(0, 0, 28 * pulse, 0, Math.PI * 2);
    ctx.fill();

    // Jagged displaced rock mounds orbiting the burrower
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2 + time * 5.2;
      const dist = 10 + (i % 2) * 5;
      ctx.fillStyle = i % 2 === 0 ? PALETTE.basaltStone : PALETTE.basaltLight;
      ctx.beginPath();
      ctx.arc(Math.cos(a) * dist, Math.sin(a) * dist * 0.82, 4.8 + (i % 3), 0, Math.PI * 2);
      ctx.fill();
    }

    // Glowing molten crackle lines bursting from underground
    ctx.strokeStyle = PALETTE.emberHot;
    ctx.lineWidth = 2.2;
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 - time * 3.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(Math.cos(a) * 16, Math.sin(a) * 14);
      ctx.stroke();
    }

    // Crisp molten core + direction indicator arrow so player reads position effortlessly
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath();
    ctx.arc(0, 0, 6.5 * pulse, 0, Math.PI * 2);
    ctx.fill();

    if (!isReflection) {
      ctx.rotate(player.aimAngle);
      ctx.fillStyle = PALETTE.emberHot;
      ctx.beginPath();
      ctx.moveTo(29, 0);
      ctx.lineTo(20, -6);
      ctx.lineTo(22, 0);
      ctx.lineTo(20, 6);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
    return;
  }

  // Compute squash-and-stretch from dash / burrow dive / erupt / movement
  const speed = Math.hypot(player.vx, player.vy);
  let scaleX = 1;
  let scaleY = 1;
  if (player.dashTimer > 0) {
    scaleX = 1.28;
    scaleY = 0.78;
  } else if (player.burrowState === 'diving') {
    scaleX = 0.72;
    scaleY = 1.24;
  } else if (player.burrowState === 'erupting') {
    scaleX = 1.32;
    scaleY = 0.82;
  } else if (speed > 40) {
    const stride = Math.sin(time * 16) * 0.06;
    scaleX = 1 + stride;
    scaleY = 1 - stride;
  }

  // Ground shadow (skip in planar water reflections)
  if (!isReflection) {
    drawGroundShadow(ctx, x, y + 12, 17, 9, 0.52);
  }

  // Bloodmoon Ult Ready ambient halo + subtle golden Orbit Glimmer
  if (player.ultCharge >= player.maxUltCharge) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const ultPulse = 0.55 + 0.45 * Math.sin(time * 6.5);
    const ringR = 24 + ultPulse * 3.5;

    ctx.strokeStyle = PALETTE.crimson;
    ctx.globalAlpha = 0.46 * ultPulse;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(x, y + 2, ringR, 0, Math.PI * 2);
    ctx.stroke();

    if (!isReflection) {
      // Subtle golden orbital shimmer arc & 3 orbiting golden sparks signaling Q / 奥义 is armed
      const orbitR = 25.5;
      for (let i = 0; i < 3; i++) {
        const a = time * 2.5 + (i * Math.PI * 2) / 3;
        const ox = x + Math.cos(a) * orbitR;
        const oy = y + Math.sin(a) * orbitR * 0.84;

        // Delicate trailing golden comet arc
        ctx.strokeStyle = PALETTE.gold;
        ctx.globalAlpha = 0.34 + 0.22 * ultPulse;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.ellipse(x, y, orbitR, orbitR * 0.84, 0, a - 0.52, a);
        ctx.stroke();

        // Crisp 4-point golden orbit diamond glint
        const sparkR = 3.2 + 1.1 * Math.sin(time * 10 + i * 2.1);
        ctx.fillStyle = PALETTE.gold;
        ctx.globalAlpha = 0.78 + 0.22 * ultPulse;
        ctx.beginPath();
        ctx.moveTo(ox, oy - sparkR);
        ctx.lineTo(ox + sparkR * 0.45, oy - sparkR * 0.45);
        ctx.lineTo(ox + sparkR, oy);
        ctx.lineTo(ox + sparkR * 0.45, oy + sparkR * 0.45);
        ctx.lineTo(ox, oy + sparkR);
        ctx.lineTo(ox - sparkR * 0.45, oy + sparkR * 0.45);
        ctx.lineTo(ox - sparkR, oy);
        ctx.lineTo(ox - sparkR * 0.45, oy - sparkR * 0.45);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = PALETTE.ivory;
        ctx.globalAlpha = 0.9;
        ctx.beginPath();
        ctx.arc(ox, oy, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  // Guaranteed-crit golden ring (after Perfect Dodge)
  if (player.guaranteedCritTimer > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = PALETTE.gold;
    ctx.globalAlpha = 0.75;
    ctx.lineWidth = 2.4;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.arc(x, y, 24, time * 4, time * 4 + Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(x, y);

  // Subtle aiming direction chevron ahead of hero (skip in water reflections)
  if (!isReflection) {
    ctx.save();
    ctx.rotate(player.aimAngle);
    ctx.fillStyle = PALETTE.ivory;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(31, 0);
    ctx.lineTo(25, -4.2);
    ctx.lineTo(26.8, 0);
    ctx.lineTo(25, 4.2);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Blink alpha subtly during iframes (not full disappear)
  if (player.iframeTimer > 0 && player.dashTimer <= 0) {
    ctx.globalAlpha = 0.65 + 0.35 * Math.sin(time * 42);
  }

  // Rotate to aim facing for stretch & silhouette
  ctx.rotate(player.aimAngle);
  ctx.scale(scaleX, scaleY);

  // Flowing Crimson Emberblade Scarf/Cape trailing behind
  const wave1 = Math.sin(time * 13) * (4.5 + Math.min(5, speed * 0.015));
  const wave2 = Math.cos(time * 10) * 6;
  ctx.fillStyle = PALETTE.crimsonDeep;
  ctx.beginPath();
  ctx.moveTo(-4, -9);
  ctx.quadraticCurveTo(-18, -11 + wave1 * 0.5, -31, -6 + wave1);
  ctx.lineTo(-26, 1 + wave2 * 0.6);
  ctx.lineTo(-32, 8 + wave1 * 0.9);
  ctx.quadraticCurveTo(-18, 11 + wave2 * 0.3, -4, 9);
  ctx.closePath();
  ctx.fill();

  // Bright crimson inner scarf highlight
  ctx.strokeStyle = PALETTE.crimson;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(-6, -4);
  ctx.quadraticCurveTo(-18, -3 + wave1 * 0.5, -28, -2 + wave1 * 0.85);
  ctx.stroke();

  // Draw weapon behind/alongside hero
  const swingAngle = getWeaponSwingOffset(player);
  drawHeroWeapon(ctx, player.weaponId, swingAngle, player.guaranteedCritTimer > 0, time);

  // Armored dark-basalt cloak shoulders
  ctx.fillStyle = player.hitFlash > 0 ? PALETTE.ivory : '#231B1A';
  ctx.beginPath();
  ctx.ellipse(-1, 0, 12.5, 14.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = player.hitFlash > 0 ? PALETTE.gold : PALETTE.forgeBronze;
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Forged steel-bronze shoulder pauldrons with directional metallic sheen
  for (const s of [-1, 1]) {
    ctx.save();
    const py = s * 10.5;
    const pGrad = ctx.createLinearGradient(-7, py - 4, 4, py + 4);
    pGrad.addColorStop(0, '#5E4942');
    pGrad.addColorStop(0.5, '#3A2C28');
    pGrad.addColorStop(1, '#1E1615');
    ctx.fillStyle = player.hitFlash > 0 ? PALETTE.ivory : pGrad;
    ctx.beginPath();
    ctx.ellipse(-2, py, 6.6, 4.6, s * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255, 212, 102, 0.42)';
    ctx.lineWidth = 1.05;
    ctx.beginPath();
    ctx.ellipse(-2.5, py - s * 0.6, 4.8, 2.4, s * 0.3, -Math.PI * 0.8, 0.2);
    ctx.stroke();
    ctx.restore();
  }

  // Hooded head & Bone Ivory mask faceplate
  ctx.fillStyle = player.hitFlash > 0 ? PALETTE.ivory : '#181212';
  ctx.beginPath();
  ctx.arc(2, 0, 9.5, 0, Math.PI * 2);
  ctx.fill();

  // Bone mask crescent on front of face
  ctx.fillStyle = PALETTE.ivory;
  ctx.beginPath();
  ctx.arc(4.5, 0, 6.2, -Math.PI * 0.45, Math.PI * 0.45);
  ctx.closePath();
  ctx.fill();

  // Glowing crimson/gold eyes!
  ctx.fillStyle = player.guaranteedCritTimer > 0 ? PALETTE.gold : PALETTE.crimson;
  ctx.beginPath();
  ctx.ellipse(7.2, -2.8, 2.2, 1.3, 0.2, 0, Math.PI * 2);
  ctx.ellipse(7.2, 2.8, 2.2, 1.3, -0.2, 0, Math.PI * 2);
  ctx.fill();

  // Hood rim accent
  ctx.strokeStyle = PALETTE.crimson;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(2, 0, 9.5, Math.PI * 0.55, Math.PI * 1.45);
  ctx.stroke();

  ctx.restore();

  // Frost/Arcane Shield Barrier
  if (player.shield > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = PALETTE.frost;
    ctx.fillStyle = 'rgba(125, 249, 255, 0.12)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.arc(x, y, player.radius + 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // === DIEGETIC AROUND-HERO COOLDOWN ARCS (never drawn in reflections) ===
  if (!isReflection) {
    const maxCharges = Math.max(1, player.maxDashCharges);
    const effectiveDashAlpha =
      typeof dashHudAlpha === 'number'
        ? clamp(dashHudAlpha, 0, 1)
        : player.dashCharges < maxCharges
          ? 1
          : 0;

    // 1. Curved Dash Pip Ticks right beneath the hero (visible while cooling down, fades gently when full)
    if (effectiveDashAlpha > 0.01) {
      const arcR = 26;
      const cy = y + 2;
      const gap = 0.085;
      const totalSpan = clamp(maxCharges * 0.24 + (maxCharges - 1) * gap, 0.34, Math.PI * 0.62);
      const segSpan = (totalSpan - gap * (maxCharges - 1)) / maxCharges;
      const startBase = Math.PI * 0.5 + totalSpan * 0.5;
      const recharge =
        player.dashCharges < maxCharges
          ? clamp(1 - player.dashCooldown / Math.max(0.01, player.dashCooldownMax), 0, 1)
          : 1;

      ctx.save();
      ctx.globalAlpha = effectiveDashAlpha * 0.92;
      ctx.lineCap = 'round';

      // Left-to-right visually along bottom curve (angles decrease from startBase down to startBase - totalSpan)
      for (let i = 0; i < maxCharges; i++) {
        const a0 = startBase - i * (segSpan + gap);
        const a1 = a0 - segSpan;

        // Dark obsidian slot backing for instant contrast on any stone/VFX
        ctx.strokeStyle = 'rgba(10, 7, 7, 0.78)';
        ctx.lineWidth = 4.6;
        ctx.beginPath();
        ctx.arc(x, cy, arcR, a1, a0, false);
        ctx.stroke();

        // Empty track inset
        ctx.strokeStyle = 'rgba(244, 237, 226, 0.16)';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.arc(x, cy, arcR, a1, a0, false);
        ctx.stroke();

        if (i < player.dashCharges) {
          // Charged pip: crisp Electric Cyan with subtle ivory highlight
          ctx.strokeStyle = PALETTE.volt;
          ctx.lineWidth = 2.6;
          ctx.beginPath();
          ctx.arc(x, cy, arcR, a1, a0, false);
          ctx.stroke();

          ctx.strokeStyle = PALETTE.ivory;
          ctx.globalAlpha = effectiveDashAlpha * 0.58;
          ctx.lineWidth = 1.0;
          ctx.beginPath();
          ctx.arc(x, cy, arcR - 0.5, a1 + 0.02, a0 - 0.02, false);
          ctx.stroke();
          ctx.globalAlpha = effectiveDashAlpha * 0.92;
        } else if (i === player.dashCharges && recharge > 0.02) {
          // Actively recharging pip: fills cleanly left-to-right in warm volt-gold
          const fillEnd = a0 - segSpan * recharge;
          ctx.strokeStyle = PALETTE.voltBright;
          ctx.lineWidth = 2.4;
          ctx.beginPath();
          ctx.arc(x, cy, arcR, fillEnd, a0, false);
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    // 2. Subtle Burrow Cooldown micro-arc when Burrow is recharging
    if (player.burrowState === 'none' && player.burrowCooldown > 0.02) {
      const burrowRatio = clamp(
        1 - player.burrowCooldown / Math.max(0.01, player.burrowCooldownMax),
        0,
        1,
      );
      const bR = effectiveDashAlpha > 0.05 ? 31.5 : 26.5;
      const cy = y + 2;
      const halfSpan = 0.28;
      const aLeft = Math.PI * 0.5 + halfSpan;
      const aRight = Math.PI * 0.5 - halfSpan;

      ctx.save();
      ctx.lineCap = 'round';

      // Dark backing
      ctx.strokeStyle = 'rgba(10, 7, 7, 0.72)';
      ctx.lineWidth = 3.8;
      ctx.beginPath();
      ctx.arc(x, cy, bR, aRight, aLeft, false);
      ctx.stroke();

      // Dim empty ember track
      ctx.strokeStyle = 'rgba(255, 94, 26, 0.22)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(x, cy, bR, aRight, aLeft, false);
      ctx.stroke();

      // Filling molten ember arc (left-to-right)
      if (burrowRatio > 0.01) {
        const fillAngle = aLeft - halfSpan * 2 * burrowRatio;
        ctx.strokeStyle = burrowRatio > 0.85 ? PALETTE.emberHot : PALETTE.ember;
        ctx.lineWidth = 2.0;
        ctx.beginPath();
        ctx.arc(x, cy, bR, fillAngle, aLeft, false);
        ctx.stroke();
      }
      ctx.restore();
    }
  }
}

function drawStatusEffects(
  ctx: CanvasRenderingContext2D,
  enemy: EnemyInstance,
  time: number,
): void {
  const r = enemy.radius;

  // Elite golden sigil beneath feet
  if (enemy.elite && !enemy.isBoss) {
    ctx.save();
    ctx.strokeStyle = PALETTE.gold;
    ctx.globalAlpha = 0.72;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(enemy.x, enemy.y + 4, r + 5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Burn flames
  if (enemy.burnStacks > 0) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const tongues = Math.min(5, 2 + enemy.burnStacks);
    for (let i = 0; i < tongues; i++) {
      const a = (i / tongues) * Math.PI * 2 + time * 4.5;
      const fx = enemy.x + Math.cos(a) * (r * 0.72);
      const fy = enemy.y + Math.sin(a) * (r * 0.55) - 4 - Math.abs(Math.sin(time * 12 + i)) * 7;
      ctx.fillStyle = i % 2 === 0 ? PALETTE.ember : PALETTE.gold;
      ctx.beginPath();
      ctx.arc(fx, fy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Chill / Frozen ice cage
  if (enemy.frozenTimer > 0 || enemy.chillTimer > 0) {
    ctx.save();
    ctx.strokeStyle = enemy.frozenTimer > 0 ? PALETTE.frostBright : PALETTE.frost;
    ctx.fillStyle = enemy.frozenTimer > 0 ? 'rgba(125, 249, 255, 0.28)' : 'rgba(125, 249, 255, 0.12)';
    ctx.lineWidth = enemy.frozenTimer > 0 ? 2.4 : 1.5;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2 + 0.3;
      const px = enemy.x + Math.cos(a) * (r + 3);
      const py = enemy.y + Math.sin(a) * (r + 3);
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  // Bleed droplets orbiting
  if (enemy.bleedStacks > 0) {
    ctx.save();
    const count = Math.min(5, enemy.bleedStacks);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 - time * 3.8;
      const bx = enemy.x + Math.cos(a) * (r + 4);
      const by = enemy.y + Math.sin(a) * (r + 4);
      ctx.fillStyle = PALETTE.crimson;
      ctx.beginPath();
      ctx.arc(bx, by, 2.8, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  // Stunned orbiting golden stars!
  if (enemy.state === 'stunned') {
    ctx.save();
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + time * 6.5;
      const sx = enemy.x + Math.cos(a) * (r * 0.85);
      const sy = enemy.y - r - 6 + Math.sin(a) * 4;
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.arc(sx, sy, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
}

function drawMiniHpBar(
  ctx: CanvasRenderingContext2D,
  enemy: EnemyInstance,
  mobileMode = false,
): void {
  if (enemy.isBoss || enemy.hp >= enemy.maxHp) return;
  const barW = Math.max(mobileMode ? 36 : 28, enemy.radius * (mobileMode ? 2.3 : 2.0));
  const barH = mobileMode ? 6.2 : 4.5;
  const pad = mobileMode ? 1.6 : 1;
  const bx = enemy.x - barW * 0.5;
  const by = enemy.y - enemy.radius - (mobileMode ? 16 : 13);
  const ratio = clamp(enemy.hp / Math.max(1, enemy.maxHp), 0, 1);

  ctx.save();
  ctx.fillStyle = 'rgba(10, 7, 7, 0.9)';
  ctx.fillRect(bx - pad, by - pad, barW + pad * 2, barH + pad * 2);
  ctx.fillStyle = enemy.elite ? PALETTE.gold : PALETTE.crimson;
  ctx.fillRect(bx, by, barW * ratio, barH);
  if (enemy.shield > 0) {
    const shieldRatio = clamp(enemy.shield / Math.max(1, enemy.maxHp * 0.5), 0, 1);
    const shieldH = mobileMode ? 2.8 : 2;
    ctx.fillStyle = PALETTE.frost;
    ctx.fillRect(bx, by - shieldH - 1.5, barW * shieldRatio, shieldH);
  }
  ctx.restore();
}

export function drawEnemy(
  ctx: CanvasRenderingContext2D,
  enemy: EnemyInstance,
  time: number,
  mobileMode = false,
  isReflection = false,
): void {
  if (!enemy.alive) return;
  if (enemy.isBoss) {
    drawBoss(ctx, enemy, time, isReflection);
    return;
  }

  const x = enemy.x;
  const y = enemy.y;
  const r = enemy.radius;
  const isWindup = enemy.state === 'windup';
  const windupPulse = isWindup ? 0.5 + 0.5 * Math.sin(time * 28) : 0;
  const flash = enemy.hitFlash > 0;

  if (!isReflection) {
    drawGroundShadow(ctx, x, y + r * 0.72, r * 0.95, r * 0.48, 0.46);

    // Windup red warning ring under enemy so player reads attacks instantaneously
    if (isWindup) {
      ctx.save();
      ctx.strokeStyle = PALETTE.crimson;
      ctx.globalAlpha = 0.55 + windupPulse * 0.45;
      ctx.lineWidth = mobileMode ? 3.1 : 2.2;
      ctx.beginPath();
      ctx.arc(x, y, r + 5 + windupPulse * 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  ctx.save();
  ctx.translate(x, y);

  // Subtle squash & stretch
  const wobble = Math.sin(time * 8 + enemy.uid) * 0.05;
  const windScale = isWindup ? 1.12 : 1;
  ctx.scale((1 + wobble) * windScale, (1 - wobble) * windScale);

  switch (enemy.defId) {
    case 'thrall': {
      // Ember Thrall: bone-masked hunched raider with jagged ember cleaver
      ctx.rotate(enemy.facing);
      // Tattered cloak body
      ctx.fillStyle = flash ? PALETTE.ivory : '#2A211F';
      ctx.beginPath();
      ctx.ellipse(-2, 0, r * 0.88, r * 0.95, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.basaltBorder;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      // Jagged bone cleaver
      const bladeRot = isWindup ? -1.1 : enemy.state === 'attack' ? 1.1 : -0.35;
      ctx.save();
      ctx.rotate(bladeRot);
      ctx.fillStyle = flash ? PALETTE.ivory : PALETTE.ivoryMuted;
      ctx.beginPath();
      ctx.moveTo(6, -2);
      ctx.lineTo(r + 14, -5);
      ctx.lineTo(r + 10, 3);
      ctx.lineTo(6, 3);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = isWindup ? PALETTE.crimson : PALETTE.ember;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.restore();

      // Skull mask
      ctx.fillStyle = flash ? '#FFFFFF' : PALETTE.ivory;
      ctx.beginPath();
      ctx.arc(4, 0, r * 0.52, 0, Math.PI * 2);
      ctx.fill();

      // Glowing ember eyes
      ctx.fillStyle = isWindup ? PALETTE.crimson : PALETTE.ember;
      ctx.fillRect(6, -4, 3.2, 2.4);
      ctx.fillRect(6, 1.6, 3.2, 2.4);
      break;
    }

    case 'acolyte': {
      // Bloodeye Acolyte: crimson hooded caster with hovering Blood Eye orb
      const hover = Math.sin(time * 5 + enemy.uid) * 3;
      ctx.translate(0, hover);
      ctx.rotate(enemy.facing);

      // Crimson robe mantle
      ctx.fillStyle = flash ? PALETTE.ivory : '#5E1120';
      ctx.beginPath();
      ctx.moveTo(-r * 1.05, -r * 0.85);
      ctx.quadraticCurveTo(r * 0.7, -r * 0.9, r * 0.85, 0);
      ctx.quadraticCurveTo(r * 0.7, r * 0.9, -r * 1.05, r * 0.85);
      ctx.lineTo(-r * 0.65, 0);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = PALETTE.crimson;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      // Hood & glowing Blood Eye emblem
      ctx.fillStyle = '#1B0D11';
      ctx.beginPath();
      ctx.arc(2, 0, r * 0.54, 0, Math.PI * 2);
      ctx.fill();

      // Hovering ritual Blood Eye orb in front of hands
      const eyeScale = isWindup ? 1.35 + windupPulse * 0.35 : 1;
      ctx.fillStyle = PALETTE.crimson;
      ctx.beginPath();
      ctx.arc(r * 0.95, 0, 5.5 * eyeScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.ivory;
      ctx.beginPath();
      ctx.ellipse(r * 0.95, 0, 3.4 * eyeScale, 1.9 * eyeScale, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#12080A';
      ctx.beginPath();
      ctx.arc(r * 1.0, 0, 1.6 * eyeScale, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'charger': {
      // Iron Charger: armored obsidian bull juggernaut with gleaming golden horns
      ctx.rotate(enemy.facing);

      // Heavy iron chassis
      ctx.fillStyle = flash ? PALETTE.ivory : '#342B29';
      ctx.beginPath();
      ctx.roundRect(-r * 0.95, -r * 0.85, r * 1.85, r * 1.7, 7);
      ctx.fill();
      ctx.strokeStyle = isWindup ? PALETTE.crimson : PALETTE.gold;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Furnace vent slit on back
      ctx.fillStyle = isWindup ? PALETTE.crimson : PALETTE.ember;
      ctx.fillRect(-r * 0.65, -4, 7, 8);

      // Sweeping golden bull horns
      ctx.fillStyle = PALETTE.gold;
      for (const s of [-1, 1]) {
        ctx.beginPath();
        ctx.moveTo(r * 0.5, s * r * 0.52);
        ctx.quadraticCurveTo(r * 1.25, s * r * 0.9, r * 1.55, s * r * 0.28);
        ctx.quadraticCurveTo(r * 1.05, s * r * 0.42, r * 0.55, s * r * 0.22);
        ctx.closePath();
        ctx.fill();
      }

      // Glowing visor slit
      ctx.fillStyle = isWindup ? PALETTE.emberHot : PALETTE.gold;
      ctx.fillRect(r * 0.48, -6, 3.5, 12);
      break;
    }

    case 'obelisk': {
      // Volt Obelisk: levitating fractured basalt & electric-cyan crystal monolith
      const bob = Math.sin(time * 4.2 + enemy.uid) * 3.5;
      ctx.translate(0, bob);

      // Rotating outer electric rune ring
      ctx.save();
      ctx.rotate(time * (isWindup ? 4.8 : 1.6));
      ctx.strokeStyle = PALETTE.volt;
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.arc(0, 0, r + 3, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();

      // Octagonal basalt shell
      ctx.fillStyle = flash ? PALETTE.ivory : '#1E272C';
      ctx.beginPath();
      ctx.moveTo(0, -r);
      ctx.lineTo(r * 0.78, -r * 0.25);
      ctx.lineTo(r * 0.62, r * 0.85);
      ctx.lineTo(-r * 0.62, r * 0.85);
      ctx.lineTo(-r * 0.78, -r * 0.25);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = PALETTE.volt;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      // Glowing cyan crystal core
      ctx.fillStyle = isWindup ? PALETTE.ivory : PALETTE.volt;
      ctx.beginPath();
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(r * 0.36, 0);
      ctx.lineTo(0, r * 0.58);
      ctx.lineTo(-r * 0.36, 0);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'crusher': {
      // Earth Crusher: broad bronze sentinel with colossal volcanic warhammer
      ctx.rotate(enemy.facing);

      // Broad bronze pauldrons
      ctx.fillStyle = flash ? PALETTE.ivory : '#523424';
      ctx.beginPath();
      ctx.ellipse(-2, 0, r * 0.86, r * 1.05, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.forgeBronze;
      ctx.lineWidth = 2.6;
      ctx.stroke();

      // Colossal volcanic warhammer
      const hammerAngle = isWindup ? -1.25 : enemy.state === 'attack' ? 0.95 : -0.45;
      ctx.save();
      ctx.rotate(hammerAngle);
      ctx.strokeStyle = '#3B2820';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(r + 16, 0);
      ctx.stroke();

      ctx.fillStyle = flash ? PALETTE.ivory : '#2A1D19';
      ctx.fillRect(r + 8, -12, 14, 24);
      ctx.strokeStyle = isWindup ? PALETTE.emberHot : PALETTE.ember;
      ctx.lineWidth = 2.5;
      ctx.strokeRect(r + 8, -12, 14, 24);
      ctx.restore();

      // Helm & glowing molten core visor
      ctx.fillStyle = '#1E1513';
      ctx.beginPath();
      ctx.arc(3, 0, r * 0.46, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.emberHot;
      ctx.fillRect(6, -5, 4, 10);
      break;
    }

    case 'splitter': {
      // Pyro Splitter: wobbling translucent molten-magma slime with glowing split cores
      const squish = Math.sin(time * 9 + enemy.uid) * 0.12;
      ctx.scale(1 + squish, 1 - squish);

      const slimeGrad = ctx.createRadialGradient(-r * 0.2, -r * 0.2, 2, 0, 0, r);
      slimeGrad.addColorStop(0, flash ? '#FFFFFF' : PALETTE.emberHot);
      slimeGrad.addColorStop(0.55, flash ? PALETTE.ivory : PALETTE.ember);
      slimeGrad.addColorStop(1, '#8C1D10');
      ctx.fillStyle = slimeGrad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Twin inner nuclei on full-sized splitter to telegraph splitting!
      ctx.fillStyle = PALETTE.ivory;
      if (enemy.scale >= 0.85) {
        ctx.beginPath();
        ctx.arc(-r * 0.3, -2, r * 0.22, 0, Math.PI * 2);
        ctx.arc(r * 0.3, 2, r * 0.22, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.beginPath();
        ctx.arc(0, 0, r * 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }

    default: {
      ctx.fillStyle = flash ? PALETTE.ivory : enemy.color;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
  }

  ctx.restore();

  if (!isReflection) {
    drawStatusEffects(ctx, enemy, time);
    drawMiniHpBar(ctx, enemy, mobileMode);
  }
}

export function drawBoss(
  ctx: CanvasRenderingContext2D,
  boss: EnemyInstance,
  time: number,
  isReflection = false,
): void {
  const x = boss.x;
  const y = boss.y;
  const r = boss.radius;
  const phase = boss.bossPhase || 1;
  const isWindup = boss.state === 'windup';
  const flash = boss.hitFlash > 0;
  const pulse = 0.7 + 0.3 * Math.sin(time * 7);

  // Colossal ground shadow (skip in water reflections)
  if (!isReflection) {
    drawGroundShadow(ctx, x, y + r * 0.78, r * 1.15, r * 0.56, 0.58);
  }

  // Boss Phase 2+ Aura Ring on ground
  if (phase >= 2) {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const auraColor =
      boss.bossId === 'storm_twins'
        ? boss.bossTwinIndex === 1
          ? PALETTE.frost
          : PALETTE.volt
        : boss.bossId === 'iron_reaper'
          ? PALETTE.ember
          : PALETTE.crimson;
    ctx.strokeStyle = auraColor;
    ctx.globalAlpha = 0.5 + 0.3 * Math.sin(time * 10);
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.arc(x, y, r + 10 + pulse * 6, 0, Math.PI * 2);
    ctx.stroke();

    ctx.setLineDash([12, 8]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(x, y, r + 18, time * 1.8, time * 1.8 + Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  ctx.save();
  ctx.translate(x, y);

  if (boss.bossId === 'iron_reaper') {
    // === ACT 1 BOSS: IRON REAPER (焦铁屠夫) ===
    ctx.rotate(boss.facing);

    // Gigantic serrated molten executioner cleaver with forged-steel metallic sheen
    const cleaverRot = isWindup ? -1.45 : boss.state === 'attack' ? 1.35 : -0.5;
    ctx.save();
    ctx.rotate(cleaverRot);
    ctx.fillStyle = '#33221C';
    ctx.fillRect(10, -4, 24, 8);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(24, -10);
    ctx.lineTo(r + 44, -16);
    ctx.lineTo(r + 48, 8);
    ctx.lineTo(24, 12);
    ctx.closePath();

    if (flash) {
      ctx.fillStyle = PALETTE.ivory;
    } else {
      const cleaverGrad = ctx.createLinearGradient(24, 12, r + 48, -16);
      cleaverGrad.addColorStop(0, '#1E1513');
      cleaverGrad.addColorStop(0.45, '#4A3832');
      cleaverGrad.addColorStop(0.78, '#7A6156');
      cleaverGrad.addColorStop(1, '#32221D');
      ctx.fillStyle = cleaverGrad;
    }
    ctx.fill();

    // Clipped fuller groove & animated diagonal brushed-steel metallic glint
    ctx.clip();
    ctx.strokeStyle = 'rgba(10, 6, 5, 0.65)';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(30, 1);
    ctx.lineTo(r + 36, -3);
    ctx.stroke();

    if (!flash) {
      drawMetallicGlintBand(
        ctx,
        24,
        r + 48,
        -16,
        12,
        time,
        phase >= 2 ? 0.82 : 0.48,
        0.1,
        phase >= 2 ? PALETTE.gold : PALETTE.emberHot,
        phase >= 2 ? 0.62 : 0.48,
      );
    }
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(24, -10);
    ctx.lineTo(r + 44, -16);
    ctx.lineTo(r + 48, 8);
    ctx.lineTo(24, 12);
    ctx.closePath();
    ctx.strokeStyle = phase >= 2 ? PALETTE.gold : PALETTE.ember;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    // Molten glowing furnace edge
    ctx.strokeStyle = PALETTE.emberHot;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(26, -10);
    ctx.lineTo(r + 44, -16);
    ctx.lineTo(r + 48, 8);
    ctx.stroke();
    ctx.restore();

    // Furnace-armored colossal torso with forged iron gradient
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(-2, 0, r * 0.92, r * 1.08, 0, 0, Math.PI * 2);
    if (flash) {
      ctx.fillStyle = PALETTE.ivory;
    } else {
      const torsoGrad = ctx.createLinearGradient(-r, -r, r, r);
      torsoGrad.addColorStop(0, '#4E3932');
      torsoGrad.addColorStop(0.5, '#2D201D');
      torsoGrad.addColorStop(1, '#160F0E');
      ctx.fillStyle = torsoGrad;
    }
    ctx.fill();
    ctx.strokeStyle = PALETTE.forgeBronze;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.restore();

    // Forged bronze shoulder pauldrons with animated metallic sheen & furnace grates
    for (const s of [-1, 1]) {
      ctx.save();
      const py = s * r * 0.72;
      ctx.beginPath();
      ctx.ellipse(-3, py, 13.5, 10.5, s * 0.2, 0, Math.PI * 2);
      const pauldronGrad = ctx.createLinearGradient(-15, py - 9, 10, py + 9);
      pauldronGrad.addColorStop(0, '#8A5A3C');
      pauldronGrad.addColorStop(0.45, '#533526');
      pauldronGrad.addColorStop(1, '#231510');
      ctx.fillStyle = flash ? PALETTE.ivory : pauldronGrad;
      ctx.fill();

      ctx.save();
      ctx.clip();
      if (!flash) {
        drawMetallicGlintBand(
          ctx,
          -17,
          12,
          py - 11,
          py + 11,
          time,
          0.42,
          s < 0 ? 0.22 : 0.68,
          PALETTE.gold,
          0.52,
        );
      }
      ctx.restore();

      ctx.strokeStyle = PALETTE.forgeBronze;
      ctx.lineWidth = 1.6;
      ctx.stroke();

      ctx.fillStyle = phase >= 2 ? PALETTE.emberHot : PALETTE.ember;
      ctx.fillRect(-7, py - 3, 9, 6);
      ctx.restore();
    }

    // Horned Iron Helm with directional specular crest
    ctx.fillStyle = '#181110';
    ctx.beginPath();
    ctx.arc(6, 0, r * 0.48, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Sweeping forged-steel horns with metallic highlight
    for (const s of [-1, 1]) {
      const hornGrad = ctx.createLinearGradient(6, s * 8, 28, s * 22);
      hornGrad.addColorStop(0, '#786B64');
      hornGrad.addColorStop(0.55, PALETTE.ivoryMuted);
      hornGrad.addColorStop(1, PALETTE.ivory);
      ctx.fillStyle = hornGrad;
      ctx.beginPath();
      ctx.moveTo(6, s * 10);
      ctx.quadraticCurveTo(18, s * 28, 28, s * 16);
      ctx.quadraticCurveTo(16, s * 16, 10, s * 6);
      ctx.closePath();
      ctx.fill();
    }

    // Furnace visor eyes
    ctx.fillStyle = isWindup ? PALETTE.ivory : PALETTE.emberHot;
    ctx.fillRect(14, -7, 5, 14);
  } else if (boss.bossId === 'storm_twins') {
    // === ACT 2 BOSS: STORM TWINS (双生雷傀 — Twin 0 Volt / Twin 1 Frost) ===
    const isFrostTwin = boss.bossTwinIndex === 1;
    const primary = isFrostTwin ? PALETTE.frost : PALETTE.volt;
    const secondary = isFrostTwin ? PALETTE.frostDeep : PALETTE.gold;

    // Orbiting metallic-edged elemental wing shards
    const shardCount = phase >= 2 ? 6 : 4;
    ctx.save();
    ctx.rotate(time * (isFrostTwin ? -2.6 : 2.8));
    for (let i = 0; i < shardCount; i++) {
      const a = (i / shardCount) * Math.PI * 2;
      const sx = Math.cos(a) * (r + 12);
      const sy = Math.sin(a) * (r + 12);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate(a);
      const shardGrad = ctx.createLinearGradient(-4, -4.5, 8, 4.5);
      shardGrad.addColorStop(0, '#1D2A30');
      shardGrad.addColorStop(0.55, primary);
      shardGrad.addColorStop(1, PALETTE.ivory);
      ctx.fillStyle = shardGrad;
      ctx.beginPath();
      ctx.moveTo(8, 0);
      ctx.lineTo(-4, 4.5);
      ctx.lineTo(-2, 0);
      ctx.lineTo(-4, -4.5);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();

    ctx.rotate(boss.facing);

    // Sleek angular metallic conduit chassis with brushed-steel specular sheen
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(r * 0.95, 0);
    ctx.lineTo(0, -r * 0.92);
    ctx.lineTo(-r * 0.95, -r * 0.45);
    ctx.lineTo(-r * 0.65, 0);
    ctx.lineTo(-r * 0.95, r * 0.45);
    ctx.lineTo(0, r * 0.92);
    ctx.closePath();

    if (flash) {
      ctx.fillStyle = PALETTE.ivory;
    } else {
      const hullGrad = ctx.createLinearGradient(-r, -r, r, r);
      hullGrad.addColorStop(0, '#364A54');
      hullGrad.addColorStop(0.45, '#1D2A31');
      hullGrad.addColorStop(0.85, '#11191E');
      hullGrad.addColorStop(1, '#2C3E47');
      ctx.fillStyle = hullGrad;
    }
    ctx.fill();

    // Clipped faceted ridge lines & sweeping conduit metallic sheen
    ctx.clip();
    ctx.strokeStyle = 'rgba(244, 237, 226, 0.22)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-r * 0.65, 0);
    ctx.lineTo(r * 0.95, 0);
    ctx.moveTo(0, -r * 0.92);
    ctx.lineTo(4, 0);
    ctx.lineTo(0, r * 0.92);
    ctx.stroke();

    if (!flash) {
      drawMetallicGlintBand(
        ctx,
        -r,
        r,
        -r,
        r,
        time,
        0.65,
        isFrostTwin ? 0.52 : 0.08,
        primary,
        0.54,
      );
    }
    ctx.restore();

    ctx.beginPath();
    ctx.moveTo(r * 0.95, 0);
    ctx.lineTo(0, -r * 0.92);
    ctx.lineTo(-r * 0.95, -r * 0.45);
    ctx.lineTo(-r * 0.65, 0);
    ctx.lineTo(-r * 0.95, r * 0.45);
    ctx.lineTo(0, r * 0.92);
    ctx.closePath();
    ctx.strokeStyle = primary;
    ctx.lineWidth = 2.8;
    ctx.stroke();

    // Twin weapons (Volt Storm Spear / Frost Dual Sabers) with specular core
    if (isFrostTwin) {
      for (const s of [-1, 1]) {
        ctx.strokeStyle = PALETTE.frostBright;
        ctx.lineWidth = 3.4;
        ctx.beginPath();
        ctx.moveTo(8, s * 14);
        ctx.quadraticCurveTo(26, s * 22, 38, s * 6);
        ctx.stroke();

        ctx.strokeStyle = PALETTE.ivory;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(11, s * 14.5);
        ctx.quadraticCurveTo(25, s * 20, 36, s * 7.5);
        ctx.stroke();
      }
    } else {
      ctx.strokeStyle = PALETTE.voltBright;
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(r + 24, 0);
      ctx.stroke();

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(r + 33, 0);
      ctx.lineTo(r + 17, -6.5);
      ctx.lineTo(r + 17, 6.5);
      ctx.closePath();
      const tipGrad = ctx.createLinearGradient(r + 17, -6, r + 33, 6);
      tipGrad.addColorStop(0, PALETTE.volt);
      tipGrad.addColorStop(0.55, PALETTE.ivory);
      tipGrad.addColorStop(1, PALETTE.voltBright);
      ctx.fillStyle = tipGrad;
      ctx.fill();
      ctx.clip();
      drawMetallicGlintBand(ctx, r + 16, r + 34, -7, 7, time, 0.95, 0.2, PALETTE.gold, 0.7);
      ctx.restore();
    }

    // Glowing core eye
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.arc(4, 0, 8, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.ivory;
    ctx.beginPath();
    ctx.arc(5, 0, 4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // === ACT 3 FINAL BOSS: CRIMSON SOVEREIGN (血月君王) ===
    const hover = Math.sin(time * 3.8) * 4;
    ctx.translate(0, hover);

    // Floating Bloodmoon Eclipse Halo behind sovereign
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const haloR = r + (phase >= 2 ? 18 : 10);
    const haloGrad = ctx.createRadialGradient(0, -6, haloR * 0.55, 0, -6, haloR * 1.45);
    haloGrad.addColorStop(0, 'rgba(255, 42, 75, 0.55)');
    haloGrad.addColorStop(0.6, 'rgba(255, 176, 32, 0.25)');
    haloGrad.addColorStop(1, 'rgba(255, 42, 75, 0)');
    ctx.fillStyle = haloGrad;
    ctx.beginPath();
    ctx.arc(0, -6, haloR * 1.45, 0, Math.PI * 2);
    ctx.fill();

    // Rotating eclipse rune sigil in Phase 2/3
    ctx.rotate(time * (phase >= 2 ? 1.8 : 0.7));
    ctx.strokeStyle = phase >= 2 ? PALETTE.gold : PALETTE.crimson;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, haloR * 0.9, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    ctx.rotate(boss.facing);

    // Billowing crimson sovereign mantle
    const wave = Math.sin(time * 9) * 8;
    ctx.fillStyle = '#4E0A16';
    ctx.beginPath();
    ctx.moveTo(-6, -r * 0.85);
    ctx.quadraticCurveTo(-r * 1.4, -r * 1.1 + wave * 0.5, -r * 1.75, -r * 0.4 + wave);
    ctx.lineTo(-r * 1.35, 0);
    ctx.lineTo(-r * 1.75, r * 0.4 - wave * 0.8);
    ctx.quadraticCurveTo(-r * 1.4, r * 1.1 - wave * 0.5, -6, r * 0.85);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = PALETTE.crimson;
    ctx.lineWidth = 2.2;
    ctx.stroke();

    // Twin floating crimson-gold crescent greatswords with metallic specular glints
    const bladeSpread = isWindup ? 0.55 : 0.25;
    for (const s of [-1, 1]) {
      ctx.save();
      ctx.translate(10, s * (r * 0.88));
      ctx.rotate(s * bladeSpread + Math.sin(time * 6 + s) * 0.12);

      ctx.save();
      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.quadraticCurveTo(18, -s * 14, 42, 0);
      ctx.quadraticCurveTo(16, -s * 4, -12, 0);
      ctx.closePath();

      const swordGrad = ctx.createLinearGradient(-12, 0, 42, -s * 10);
      swordGrad.addColorStop(0, '#6B0D1C');
      swordGrad.addColorStop(0.42, PALETTE.crimson);
      swordGrad.addColorStop(0.78, PALETTE.crimsonBright);
      swordGrad.addColorStop(1, PALETTE.gold);
      ctx.fillStyle = swordGrad;
      ctx.fill();

      ctx.clip();
      drawMetallicGlintBand(
        ctx,
        -12,
        43,
        -14,
        14,
        time,
        0.72,
        s < 0 ? 0.12 : 0.62,
        PALETTE.gold,
        0.72,
      );
      ctx.restore();

      ctx.beginPath();
      ctx.moveTo(-12, 0);
      ctx.quadraticCurveTo(18, -s * 14, 42, 0);
      ctx.quadraticCurveTo(16, -s * 4, -12, 0);
      ctx.closePath();
      ctx.strokeStyle = PALETTE.gold;
      ctx.lineWidth = 2;
      ctx.stroke();
      ctx.restore();
    }

    // Polished obsidian royal carapace with metallic gold sheen
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    if (flash) {
      ctx.fillStyle = PALETTE.ivory;
    } else {
      const armorGrad = ctx.createLinearGradient(-r * 0.7, -r * 0.7, r * 0.7, r * 0.7);
      armorGrad.addColorStop(0, '#3C2326');
      armorGrad.addColorStop(0.48, '#1B1012');
      armorGrad.addColorStop(1, '#0E0809');
      ctx.fillStyle = armorGrad;
    }
    ctx.fill();

    ctx.clip();
    if (!flash) {
      drawMetallicGlintBand(
        ctx,
        -r * 0.75,
        r * 0.75,
        -r * 0.75,
        r * 0.75,
        time,
        0.38,
        0.35,
        PALETTE.gold,
        0.44,
      );
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 2.5;
    ctx.stroke();

    // Gilded Sovereign Crown Spires with animated gold specular glint
    ctx.save();
    ctx.beginPath();
    for (let i = -1; i <= 1; i++) {
      ctx.moveTo(-4, i * 8 - 3.2);
      ctx.lineTo(-17, i * 11);
      ctx.lineTo(-4, i * 8 + 3.2);
      ctx.closePath();
    }
    const crownGrad = ctx.createLinearGradient(-17, -14, -4, 14);
    crownGrad.addColorStop(0, PALETTE.ivory);
    crownGrad.addColorStop(0.38, PALETTE.emberHot);
    crownGrad.addColorStop(0.7, PALETTE.gold);
    crownGrad.addColorStop(1, '#9E5D12');
    ctx.fillStyle = crownGrad;
    ctx.fill();
    ctx.clip();
    drawMetallicGlintBand(ctx, -18, -3, -15, 15, time, 0.85, 0.45, PALETTE.emberHot, 0.76);
    ctx.restore();

    // Blazing crimson monarch eyes
    ctx.fillStyle = isWindup ? PALETTE.ivory : PALETTE.crimsonBright;
    ctx.beginPath();
    ctx.ellipse(10, -5, 4.2, 2.2, 0.25, 0, Math.PI * 2);
    ctx.ellipse(10, 5, 4.2, 2.2, -0.25, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
  drawStatusEffects(ctx, boss, time);
}

export function drawSlashArc(ctx: CanvasRenderingContext2D, arc: SlashArc): void {
  const progress = clamp(arc.age / Math.max(0.001, arc.duration), 0, 1);
  const alpha = 1 - Math.pow(progress, 1.8);
  if (alpha <= 0.01) return;

  const is360 = arc.arcSpan >= Math.PI * 1.85;
  const halfSpan = arc.arcSpan * 0.5;
  const sweepDir = arc.comboStep === 1 ? -1 : 1;
  const sweepHead = arc.angle + sweepDir * (-halfSpan + arc.arcSpan * Math.min(1, progress * 1.55));
  const startA = is360 ? arc.angle - Math.PI : Math.min(arc.angle - halfSpan * sweepDir, sweepHead);
  const endA = is360 ? arc.angle + Math.PI : Math.max(arc.angle - halfSpan * sweepDir, sweepHead);

  const outerR = arc.range * (0.94 + progress * 0.1);
  const innerR = outerR * (arc.isUltimate ? 0.36 : arc.comboStep === 2 ? 0.44 : 0.54);

  ctx.save();
  ctx.translate(arc.x, arc.y);
  ctx.globalCompositeOperation = 'lighter';

  // Outer elemental bloom crescent
  ctx.globalAlpha = alpha * (arc.isUltimate ? 0.68 : 0.48);
  ctx.fillStyle = arc.color || PALETTE.crimson;
  ctx.beginPath();
  ctx.arc(0, 0, outerR, startA, endA, false);
  ctx.arc(0, 0, innerR, endA, startA, true);
  ctx.closePath();
  ctx.fill();

  // Mid bright accent crescent
  ctx.globalAlpha = alpha * 0.85;
  ctx.strokeStyle = arc.isParryFlash ? PALETTE.gold : arc.accent || PALETTE.gold;
  ctx.lineWidth = arc.isUltimate ? 10 : arc.comboStep === 2 ? 7 : 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 0.92, startA, endA, false);
  ctx.stroke();

  // Razor-sharp white-hot cutting edge
  ctx.globalAlpha = alpha * 0.96;
  ctx.strokeStyle = PALETTE.ivory;
  ctx.lineWidth = arc.isParryFlash ? 5 : arc.isUltimate ? 4.5 : 2.6;
  ctx.beginPath();
  ctx.arc(0, 0, outerR * 0.97, startA, endA, false);
  ctx.stroke();

  // Extra golden parry cross-flare when this slash deflected projectiles!
  if (arc.isParryFlash) {
    const fx = Math.cos(arc.angle) * (outerR * 0.72);
    const fy = Math.sin(arc.angle) * (outerR * 0.72);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = PALETTE.gold;
    ctx.lineWidth = 3.2;
    const flare = 26 * (1 - progress * 0.4);
    ctx.beginPath();
    ctx.moveTo(fx - flare, fy);
    ctx.lineTo(fx + flare, fy);
    ctx.moveTo(fx, fy - flare);
    ctx.lineTo(fx, fy + flare);
    ctx.stroke();
  }

  ctx.restore();
}

export function drawProjectile(
  ctx: CanvasRenderingContext2D,
  proj: Projectile,
  time: number,
  mobileMode = false,
  parryReady = false,
): void {
  const angle = Math.atan2(proj.vy, proj.vx);
  const speed = Math.hypot(proj.vx, proj.vy);
  const r = proj.radius;
  const tailLen = Math.min(44, Math.max(14, speed * 0.065)) * (proj.parried ? 1.55 : 1);

  ctx.save();
  ctx.translate(proj.x, proj.y);
  ctx.rotate(angle);

  // Outer glow & comet trail
  ctx.globalCompositeOperation = 'lighter';
  const color = proj.parried ? PALETTE.gold : proj.color || PALETTE.crimson;

  const trailGrad = ctx.createLinearGradient(r, 0, -tailLen, 0);
  trailGrad.addColorStop(0, color);
  trailGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = trailGrad;
  ctx.beginPath();
  ctx.moveTo(r * 0.6, -r * 0.85);
  ctx.lineTo(-tailLen, 0);
  ctx.lineTo(r * 0.6, r * 0.85);
  ctx.closePath();
  ctx.fill();

  // Supercharged Parried Aura Ring!
  if (proj.parried) {
    const pulse = 0.85 + 0.25 * Math.sin(time * 32);
    ctx.strokeStyle = PALETTE.voltBright;
    ctx.lineWidth = mobileMode ? 3.0 : 2.4;
    ctx.beginPath();
    ctx.arc(0, 0, r * 1.65 * pulse, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Main energy orb
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(0, 0, r * (proj.parried ? 1.25 : 1.05), 0, Math.PI * 2);
  ctx.fill();

  // Hot ivory core
  ctx.fillStyle = PALETTE.ivory;
  ctx.beginPath();
  ctx.arc(r * 0.12, 0, r * 0.54, 0, Math.PI * 2);
  ctx.fill();

  // Crisp dark contrast outline on enemy projectiles so they pop off any floor tile!
  if (proj.owner === 'enemy' && !proj.parried) {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = '#12080A';
    ctx.lineWidth = mobileMode ? 2.2 : 1.6;
    ctx.beginPath();
    ctx.arc(0, 0, r + (mobileMode ? 1.5 : 1.2), 0, Math.PI * 2);
    ctx.stroke();

    // Parry-Window Telegraph Shimmer: pulsing Electric-Cyan / White Cross-Star Glint!
    if (parryReady) {
      const pulse = 0.5 + 0.5 * Math.sin(time * 28 + proj.id);
      const ringR = r + (mobileMode ? 7.5 : 6.2) + pulse * 3.0;
      const starArm = r * 1.85 + (mobileMode ? 9.5 : 7.5) + pulse * 4.5;
      const diagArm = starArm * 0.44;
      const starThick = Math.max(1.8, r * 0.28);

      ctx.save();
      ctx.rotate(-angle);

      // Subtle dark contrast ring behind cyan parry ring
      ctx.strokeStyle = 'rgba(10, 7, 7, 0.58)';
      ctx.lineWidth = mobileMode ? 4.2 : 3.4;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();

      ctx.globalCompositeOperation = 'lighter';

      // Crisp Electric-Cyan parry-ready telegraph halo
      ctx.strokeStyle = PALETTE.volt;
      ctx.globalAlpha = 0.72 + pulse * 0.28;
      ctx.lineWidth = mobileMode ? 2.3 : 1.8;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();

      // Secondary rotating 45-degree mini-glint rays
      ctx.strokeStyle = PALETTE.voltBright;
      ctx.globalAlpha = 0.55 + pulse * 0.35;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-diagArm, -diagArm);
      ctx.lineTo(diagArm, diagArm);
      ctx.moveTo(diagArm, -diagArm);
      ctx.lineTo(-diagArm, diagArm);
      ctx.stroke();

      // Razor-sharp 4-point Electric-Cyan outer cross-star glint
      ctx.fillStyle = PALETTE.volt;
      ctx.globalAlpha = 0.8 + pulse * 0.2;
      ctx.beginPath();
      ctx.moveTo(0, -starArm);
      ctx.lineTo(starThick, -starThick);
      ctx.lineTo(starArm, 0);
      ctx.lineTo(starThick, starThick);
      ctx.lineTo(0, starArm);
      ctx.lineTo(-starThick, starThick);
      ctx.lineTo(-starArm, 0);
      ctx.lineTo(-starThick, -starThick);
      ctx.closePath();
      ctx.fill();

      // White-hot ivory cross-star inner core
      const coreArm = starArm * 0.7;
      const coreThick = starThick * 0.52;
      ctx.fillStyle = PALETTE.ivory;
      ctx.globalAlpha = 0.92 + pulse * 0.08;
      ctx.beginPath();
      ctx.moveTo(0, -coreArm);
      ctx.lineTo(coreThick, -coreThick);
      ctx.lineTo(coreArm, 0);
      ctx.lineTo(coreThick, coreThick);
      ctx.lineTo(0, coreArm);
      ctx.lineTo(-coreThick, coreThick);
      ctx.lineTo(-coreArm, 0);
      ctx.lineTo(-coreThick, -coreThick);
      ctx.closePath();
      ctx.fill();

      ctx.restore();
    }
  }

  ctx.restore();
}

export function drawPickup(
  ctx: CanvasRenderingContext2D,
  pickup: Pickup,
  time: number,
): void {
  const bob = Math.sin(time * 5.5 + pickup.id) * 3;
  const x = pickup.x;
  const y = pickup.y + bob;

  drawGroundShadow(ctx, pickup.x, pickup.y + 9, 8, 4, 0.38);

  ctx.save();
  ctx.translate(x, y);

  if (pickup.kind === 'gold') {
    const spinW = 0.45 + 0.55 * Math.abs(Math.cos(time * 5 + pickup.id));
    ctx.scale(spinW, 1);
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = PALETTE.emberHot;
    ctx.lineWidth = 1.6;
    ctx.stroke();
    ctx.fillStyle = '#5C3A06';
    ctx.fillRect(-1.5, -3.5, 3, 7);
  } else if (pickup.kind === 'heal') {
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(52, 245, 153, 0.25)';
    ctx.beginPath();
    ctx.arc(0, 0, 14, 0, Math.PI * 2);
    ctx.fill();

    ctx.globalCompositeOperation = 'source-over';
    ctx.fillStyle = PALETTE.emerald;
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(8, 0);
    ctx.lineTo(0, 9);
    ctx.lineTo(-8, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = PALETTE.ivory;
    ctx.fillRect(-1.5, -4.5, 3, 9);
    ctx.fillRect(-4.5, -1.5, 9, 3);
  } else {
    // ult_orb
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = 'rgba(255, 42, 75, 0.34)';
    ctx.beginPath();
    ctx.arc(0, 0, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = PALETTE.crimson;
    ctx.beginPath();
    ctx.arc(0, 0, 7.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = PALETTE.gold;
    ctx.beginPath();
    ctx.arc(0, 0, 3.6, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

export interface AutoAimTarget {
  x: number;
  y: number;
  kind: 'enemy' | 'projectile';
  radius?: number;
}

/**
 * Crisp mobile touch auto-aim target reticle:
 * - 'enemy': animated crimson/gold corner-bracket lock reticle
 * - 'projectile': electric-cyan pulsing parry-lock ring
 */
export function drawAutoAimReticle(
  ctx: CanvasRenderingContext2D,
  target: AutoAimTarget,
  time: number,
  resolvedRadius?: number,
): void {
  ctx.save();
  ctx.translate(target.x, target.y);

  if (target.kind === 'projectile') {
    const baseR = resolvedRadius ?? target.radius ?? 9;
    const pulse = 0.5 + 0.5 * Math.sin(time * 22);
    const ringR = baseR + 12 + pulse * 4;

    // Dark backing ring for crisp contrast on bright floor/VFX
    ctx.strokeStyle = 'rgba(10, 7, 7, 0.72)';
    ctx.lineWidth = 5.2;
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Rotating electric-cyan outer parry ring
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.rotate(time * 5.2);
    ctx.strokeStyle = PALETTE.volt;
    ctx.globalAlpha = 0.92;
    ctx.lineWidth = 2.8;
    ctx.setLineDash([11, 7]);
    ctx.beginPath();
    ctx.arc(0, 0, ringR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // Inner bright parry-ready rim
    ctx.strokeStyle = PALETTE.voltBright;
    ctx.globalAlpha = 0.75 + pulse * 0.25;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.arc(0, 0, baseR + 5.5, 0, Math.PI * 2);
    ctx.stroke();

    // 4 inward diagonal parry chevrons
    ctx.strokeStyle = PALETTE.ivory;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    const outerTick = ringR + 6;
    const innerTick = ringR - 2;
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) * 0.5 + Math.PI * 0.25;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * outerTick, Math.sin(a) * outerTick);
      ctx.lineTo(Math.cos(a) * innerTick, Math.sin(a) * innerTick);
      ctx.stroke();
    }
    ctx.restore();
  } else {
    // Locked enemy: animated crimson/gold corner-bracket reticle
    const baseR = resolvedRadius ?? target.radius ?? 22;
    const pulse = Math.sin(time * 7.5);
    const boxR = baseR + 10 + pulse * 2.4;
    const arm = clamp(boxR * 0.42, 9, 17);

    // Subtle rotating crimson inner target halo
    ctx.save();
    ctx.rotate(time * 1.4);
    ctx.strokeStyle = PALETTE.crimson;
    ctx.globalAlpha = 0.36;
    ctx.lineWidth = 1.8;
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(0, 0, baseR + 5.5, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.restore();

    const drawBrackets = (strokeStyle: string, lineWidth: number): void => {
      ctx.strokeStyle = strokeStyle;
      ctx.lineWidth = lineWidth;
      ctx.lineCap = 'square';
      ctx.lineJoin = 'miter';
      ctx.beginPath();
      for (const sx of [-1, 1]) {
        for (const sy of [-1, 1]) {
          const cx = sx * boxR;
          const cy = sy * boxR;
          ctx.moveTo(cx - sx * arm, cy);
          ctx.lineTo(cx, cy);
          ctx.lineTo(cx, cy - sy * arm);
        }
      }
      ctx.stroke();
    };

    // High-contrast obsidian shadow stroke beneath gold brackets
    ctx.globalAlpha = 0.8;
    drawBrackets('#0A0707', 5.0);

    // Crisp gold corner brackets
    ctx.globalAlpha = 0.94;
    drawBrackets(PALETTE.gold, 2.7);

    // Pulsing crimson cardinal accent ticks
    const tickIn = boxR - 2.5;
    const tickOut = boxR + 4.5 + Math.max(0, pulse) * 1.5;
    ctx.strokeStyle = PALETTE.crimsonBright;
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(0, -tickOut);
    ctx.lineTo(0, -tickIn);
    ctx.moveTo(0, tickOut);
    ctx.lineTo(0, tickIn);
    ctx.moveTo(-tickOut, 0);
    ctx.lineTo(-tickIn, 0);
    ctx.moveTo(tickOut, 0);
    ctx.lineTo(tickIn, 0);
    ctx.stroke();
  }

  ctx.restore();
}

export interface HitConfirmPulse {
  progress: number; // 0 (just landed) -> 1 (faded out)
  kind: 'hit' | 'crit' | 'parry';
}

/**
 * Sleek minimal tactical crimson/ivory desktop aim crosshair with expanding hit-confirm X ticks
 * on hit, crit, or parry events.
 */
export function drawDesktopCrosshair(
  ctx: CanvasRenderingContext2D,
  pos: Vec2,
  time: number,
  hitConfirm: HitConfirmPulse | null = null,
): void {
  const pulse = 0.5 + 0.5 * Math.sin(time * 5.2);
  const hcActive = hitConfirm !== null && hitConfirm.progress < 1;
  const hcProg = hcActive ? clamp(hitConfirm.progress, 0, 1) : 1;
  const hcFade = hcActive ? 1 - hcProg : 0;
  const hcEase = hcActive ? 1 - Math.pow(1 - hcProg, 2.2) : 0;
  const recoil = hcActive
    ? (hitConfirm.kind === 'hit' ? 2.6 : 4.4) * Math.sin(hcFade * Math.PI * 0.5)
    : 0;

  const innerGap = 5.5 + recoil;
  const outerTip = 11.5 + recoil;

  ctx.save();
  ctx.translate(pos.x, pos.y);
  ctx.lineCap = 'round';

  // 1. Subtle obsidian backing ring & cardinal ticks for crisp visibility on any floor/VFX
  ctx.strokeStyle = 'rgba(10, 7, 7, 0.78)';
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(0, -outerTip);
  ctx.lineTo(0, -innerGap);
  ctx.moveTo(0, innerGap);
  ctx.lineTo(0, outerTip);
  ctx.moveTo(-outerTip, 0);
  ctx.lineTo(-innerGap, 0);
  ctx.moveTo(innerGap, 0);
  ctx.lineTo(outerTip, 0);
  ctx.stroke();

  // Delicate outer tactical halo ring
  ctx.strokeStyle = 'rgba(255, 42, 75, 0.34)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.arc(0, 0, innerGap + 3.2 + pulse * 0.5, 0, Math.PI * 2);
  ctx.stroke();

  // 2. Crisp ivory cardinal crosshair bars with crimson outer tips
  ctx.strokeStyle = PALETTE.ivory;
  ctx.lineWidth = 1.65;
  ctx.beginPath();
  ctx.moveTo(0, -outerTip + 1.5);
  ctx.lineTo(0, -innerGap);
  ctx.moveTo(0, innerGap);
  ctx.lineTo(0, outerTip - 1.5);
  ctx.moveTo(-outerTip + 1.5, 0);
  ctx.lineTo(-innerGap, 0);
  ctx.moveTo(innerGap, 0);
  ctx.lineTo(outerTip - 1.5, 0);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.crimson;
  ctx.lineWidth = 1.85;
  ctx.beginPath();
  ctx.moveTo(0, -outerTip);
  ctx.lineTo(0, -outerTip + 2.4);
  ctx.moveTo(0, outerTip - 2.4);
  ctx.lineTo(0, outerTip);
  ctx.moveTo(-outerTip, 0);
  ctx.lineTo(-outerTip + 2.4, 0);
  ctx.moveTo(outerTip - 2.4, 0);
  ctx.lineTo(outerTip, 0);
  ctx.stroke();

  // Center pinpoint dot (dark outline + glowing crimson/ivory center)
  ctx.fillStyle = '#0A0707';
  ctx.beginPath();
  ctx.arc(0, 0, 2.7, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle =
    hcActive && hitConfirm.kind === 'parry'
      ? PALETTE.volt
      : hcActive && hitConfirm.kind === 'crit'
        ? PALETTE.gold
        : PALETTE.crimsonBright;
  ctx.beginPath();
  ctx.arc(0, 0, 1.55, 0, Math.PI * 2);
  ctx.fill();

  // 3. Expanding diagonal X Hit-Confirm Pulse when hit / crit / parry lands!
  if (hcActive && hcFade > 0.01) {
    const isParry = hitConfirm.kind === 'parry';
    const isCrit = hitConfirm.kind === 'crit';
    const hcColor = isParry ? PALETTE.volt : isCrit ? PALETTE.gold : PALETTE.ivory;
    const d0 = 4.5 + hcEase * (isParry ? 7.5 : isCrit ? 6.5 : 4.5);
    const d1 = d0 + (isParry ? 8.5 : isCrit ? 7.2 : 5.2);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = hcFade * 0.96;
    ctx.strokeStyle = hcColor;
    ctx.lineWidth = isParry ? 2.6 : isCrit ? 2.2 : 1.75;
    ctx.beginPath();
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        ctx.moveTo(sx * d0 * 0.7071, sy * d0 * 0.7071);
        ctx.lineTo(sx * d1 * 0.7071, sy * d1 * 0.7071);
      }
    }
    ctx.stroke();

    // Extra crisp expanding ring on crit / parry confirms
    if (isCrit || isParry) {
      const ringR = 8 + hcEase * (isParry ? 17 : 13);
      ctx.globalAlpha = hcFade * 0.72;
      ctx.strokeStyle = isParry ? PALETTE.gold : PALETTE.emberHot;
      ctx.lineWidth = isParry ? 1.9 : 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, ringR, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

