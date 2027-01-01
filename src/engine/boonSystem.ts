import {
  getBoonById,
  getChaosById,
  getDuoBoonById,
  getRelicById,
} from '../data/boons';
import { getWeaponDef, getWeaponModById } from '../data/weapons';
import { ElementId, LiveBuildStats, PlayerState } from '../types';

export interface ComputedPlayerStats {
  // Techniques: boons that change how a move works
  slashWaveDamage: number;
  finisherMeteorDamage: number;
  dashPhantomDamage: number;
  finisherThunderDamage: number;
  orbitBladeCount: number;
  orbitBladeDamage: number;
  finisherIceDamage: number;
  killBats: number;
  batDamage: number;
  finisherWhirl: boolean;
  knockbackMult: number;
  boilingBloodDamage: number;
  superconductDamage: number;
  bloodCrystals: number;
  bloodCrystalDamage: number;
  whirlHeal: number;

  // Core mobility & defense
  moveSpeed: number;
  maxHp: number;
  damageTakenMult: number;
  roomStartShield: number;
  roomClearHeal: number;
  killHeal: number;
  goldGainMult: number;

  // Melee combat
  meleeDamageMult: number;
  meleeRangeMult: number;
  attackSpeedMult: number;
  critChance: number;
  critMult: number;
  elementalDamageMult: number;
  allDamageMult: number;
  executeBonus: number;
  vsChillDamageBonus: number;
  thermalShockBonus: number;
  thermalPulseDamage: number;

  // Finisher & Weapon Forge mods
  finisherWaveDamage: number;
  finisherWavePierce: boolean;
  finisherRangeMult: number;
  finisherPull: boolean;
  finisherDamageMult: number;
  hitDashRefund: number;
  killDashRefund: number;

  // Dash & Perfect Dodge
  maxDashCharges: number;
  dashSpeed: number;
  dashDuration: number;
  dashCooldown: number;
  dashFireTrail: boolean;
  fireTrailDamage: number;
  dashLightningDamage: number;
  dashFrostRing: boolean;
  dashKnivesCount: number;
  dashKnivesDamage: number;
  dashBombDamage: number;
  dashBombRadius: number;
  postDashDamageBonus: number;
  postDashCritBonus: number;
  perfectDodgeCooldown: number;
  bulletTimeDuration: number;
  guaranteedCritDuration: number;

  // Parry
  parryWindowBonus: number;
  parryArcBonus: number;
  parryRangeMult: number;
  parryDamageMult: number;
  parrySplitCount: number;
  parryExplosion: boolean;
  parryResetDash: boolean;
  parryNextStrikeBonus: number;
  parryHeal: number;
  parryUltBonus: number;
  parryStyleBoost: number;
  parryDodgeLightning: number;

  // Burrow Strike
  burrowCooldown: number;
  burrowMaxDuration: number;
  burrowSpeed: number;
  burrowRadius: number;
  burrowDamage: number;
  burrowStun: number;
  burrowLavaPool: boolean;
  burrowLightningStrikes: number;
  burrowLightningDamage: number;
  burrowRefundDash: boolean;
  burrowFreezeDuration: number;
  burrowShieldGain: number;
  burrowAftershock: boolean;
  burrowShards: number;

  // Status & Elemental triggers
  burnApply: number;
  burnDps: number;
  burnDeathExplode: boolean;
  burnExplodeDamage: number;
  burnExplodeRadius: number;
  chainLightningBounces: number;
  chainLightningDamage: number;
  plasmaDetonate: boolean;
  plasmaDamage: number;
  applyChillDuration: number;
  frostShatter: boolean;
  frostShatterDamage: number;
  frostShatterRadius: number;
  bleedApply: number;
  bleedBurstDamage: number;
  critCrimsonLightning: number;

  // Ultimate
  ultDamage: number;
  ultRadius: number;
  ultChargeRateMult: number;
  critUltBonus: number;
  ultFireballs: number;
  ultLightningCount: number;
  ultHeal: number;
  ultFrenzyDuration: number;

  // Chaos enemy modifiers
  enemyProjSpeedMult: number;
  enemySpeedMult: number;
  enemyHpMult: number;
  enemyScaleMult: number;
  enemyDeathExplode: number;
  enemyDeathExplodeRadius: number;

  // Primary visual element for slashes
  primaryElement?: ElementId;
}

export function computePlayerStats(player: PlayerState): ComputedPlayerStats {
  const weapon = getWeaponDef(player.weaponId);

  let moveSpeedBonus = 0;
  let maxHpBonus = 0;
  let maxHpMult = 1;
  let damageReduction = 0;
  let playerDamageTakenMult = 1;
  let roomStartShield = 0;
  let roomClearHeal = 0;
  let killHeal = 0;
  let goldGainMult = 1;
  let damagePer100Gold = 0;

  let meleeDamageBonus = 0;
  let meleeDamageMult = 1;
  let meleeRangeMult = 1;
  let attackSpeedBonus = 0;
  let attackSpeedMult = 1;
  let critChanceBonus = 0;
  let critMultBonus = 0;
  let elementalDamageMult = 1;
  let allDamageMult = 1;
  let executeBonus = 0;
  let vsChillDamageBonus = 0;
  let thermalShockBonus = 0;
  let thermalPulseDamage = 0;

  let finisherWaveDamage = 0;
  let finisherWavePierce = false;
  let finisherRangeMult = 1;
  let finisherPull = false;
  let finisherDamageMult = 1;
  let hitDashRefund = 0;
  let killDashRefund = 0;

  let extraDashCharges = 0;
  let dashCooldownReduction = 0;
  let dashFireTrail = false;
  let fireTrailDamage = 0;
  let dashLightningDamage = 0;
  let dashFrostRing = false;
  let dashKnivesCount = 0;
  let dashKnivesDamage = 0;
  let dashBombDamage = 0;
  let dashBombRadius = 0;
  let postDashDamageBonus = 0;
  let postDashCritBonus = 0;
  let perfectDodgeCooldownReduction = 0;
  let bulletTimeDurationBonus = 0;
  let guaranteedCritBonusDuration = 0;

  let parryRangeMult = 1;
  let parryDamageBonus = 0;
  let parrySplitCount = 1;
  let parryExplosion = false;
  let parryResetDash = false;
  let parryNextStrikeBonus = 0;
  let parryHeal = 0;
  let parryUltBonus = 0;
  let parryStyleBoost = 0;
  let parryDodgeLightning = 0;

  let burrowCooldownMult = 1;
  let burrowSpeedMult = 1;
  let burrowRadiusBonus = 0;
  let burrowRadiusMult = 1;
  let burrowDamageBonus = 0;
  let burrowDamageMult = 1;
  let burrowLavaPool = false;
  let burrowLightningStrikes = 0;
  let burrowLightningDamage = 0;
  let burrowRefundDash = false;
  let burrowFreezeDuration = 0;
  let burrowShieldGain = 0;
  let burrowAftershock = false;
  let burrowShards = 0;

  let slashWaveDamage = 0;
  let finisherMeteorDamage = 0;
  let dashPhantomDamage = 0;
  let finisherThunderDamage = 0;
  let orbitBladeCount = 0;
  let orbitBladeDamage = 0;
  let finisherIceDamage = 0;
  let killBats = 0;
  let batDamage = 0;
  let finisherWhirl = false;
  let knockbackMult = 1;
  let boilingBloodDamage = 0;
  let superconductDamage = 0;
  let bloodCrystals = 0;
  let bloodCrystalDamage = 0;
  let whirlHeal = 0;

  let burnApply = 0;
  let burnDpsBonus = 0;
  let burnDeathExplode = false;
  let burnExplodeDamage = 0;
  let burnExplodeRadius = 0;
  let chainLightningBounces = 0;
  let chainLightningDamage = 0;
  let plasmaDetonate = false;
  let plasmaDamage = 0;
  let applyChillDuration = 0;
  let frostShatter = false;
  let frostShatterDamage = 0;
  let frostShatterRadius = 0;
  let bleedApply = 0;
  let bleedBurstDamage = 0;
  let critCrimsonLightning = 0;

  let ultDamageBonus = 0;
  let ultChargeRateBonus = 0;
  let critUltBonus = 0;
  let ultFireballs = 0;
  let ultLightningCount = 0;
  let ultHeal = 0;
  let ultFrenzyDuration = 0;

  let enemyProjSpeedMult = 1;
  let enemySpeedMult = 1;
  let enemyHpMult = 1;
  let enemyScaleMult = 1;
  let enemyDeathExplode = 0;
  let enemyDeathExplodeRadius = 0;

  const elementWeights: Record<ElementId, number> = {
    ember: 0,
    volt: 0,
    frost: 0,
    blood: 0,
  };

  const applyEffectBag = (effects: Record<string, number | boolean>) => {
    const num = (k: string): number => (typeof effects[k] === 'number' ? (effects[k] as number) : 0);
    const bool = (k: string): boolean => effects[k] === true;

    moveSpeedBonus += num('moveSpeedBonus');
    slashWaveDamage += num('slashWaveDamage');
    finisherMeteorDamage += num('finisherMeteorDamage');
    dashPhantomDamage += num('dashPhantomDamage');
    finisherThunderDamage += num('finisherThunderDamage');
    orbitBladeCount += num('orbitBladeCount');
    orbitBladeDamage += num('orbitBladeDamage');
    finisherIceDamage += num('finisherIceDamage');
    killBats += num('killBats');
    batDamage += num('batDamage');
    if (num('knockbackMult') > 0) knockbackMult *= num('knockbackMult');
    boilingBloodDamage += num('boilingBloodDamage');
    superconductDamage += num('superconductDamage');
    bloodCrystals += num('bloodCrystals');
    bloodCrystalDamage += num('bloodCrystalDamage');
    finisherWhirl = finisherWhirl || bool('finisherWhirl');
    whirlHeal += num('whirlHeal');
    maxHpBonus += num('maxHpBonus');
    if (num('maxHpMult') > 0) maxHpMult *= num('maxHpMult');
    damageReduction += num('damageReduction');
    if (num('playerDamageTakenMult') > 0) playerDamageTakenMult *= num('playerDamageTakenMult');
    roomStartShield += num('roomStartShield');
    roomClearHeal += num('roomClearHeal');
    killHeal += num('killHeal');
    if (num('goldGainMult') > 0) goldGainMult *= num('goldGainMult');
    damagePer100Gold += num('damagePer100Gold');

    meleeDamageBonus += num('meleeDamageBonus');
    if (num('meleeDamageMult') > 0) meleeDamageMult *= num('meleeDamageMult');
    if (num('meleeRangeMult') > 0) meleeRangeMult *= num('meleeRangeMult');
    attackSpeedBonus += num('attackSpeedBonus');
    if (num('attackSpeedMult') > 0) attackSpeedMult *= num('attackSpeedMult');
    critChanceBonus += num('critChanceBonus');
    critMultBonus += num('critMultBonus');
    if (num('elementalDamageMult') > 0) elementalDamageMult *= num('elementalDamageMult');
    if (num('allDamageMult') > 0) allDamageMult *= num('allDamageMult');
    executeBonus += num('executeBonus');
    vsChillDamageBonus += num('vsChillDamageBonus');
    thermalShockBonus += num('thermalShockBonus');
    thermalPulseDamage += num('thermalPulseDamage');

    finisherWaveDamage += num('finisherWaveDamage');
    if (bool('finisherWavePierce')) finisherWavePierce = true;
    if (num('finisherRangeMult') > 0) finisherRangeMult *= num('finisherRangeMult');
    if (bool('finisherPull')) finisherPull = true;
    if (num('finisherDamageMult') > 0) finisherDamageMult *= num('finisherDamageMult');
    hitDashRefund += num('hitDashRefund');
    killDashRefund += num('killDashRefund');

    extraDashCharges += num('extraDashCharges');
    dashCooldownReduction += num('dashCooldownReduction');
    if (bool('dashFireTrail')) dashFireTrail = true;
    fireTrailDamage += num('fireTrailDamage');
    dashLightningDamage += num('dashLightningDamage');
    if (bool('dashFrostRing')) dashFrostRing = true;
    dashKnivesCount += num('dashKnivesCount');
    dashKnivesDamage = Math.max(dashKnivesDamage, num('dashKnivesDamage'));
    dashBombDamage += num('dashBombDamage');
    dashBombRadius = Math.max(dashBombRadius, num('dashBombRadius'));
    postDashDamageBonus += num('postDashDamageBonus');
    postDashCritBonus += num('postDashCritBonus');
    perfectDodgeCooldownReduction += num('perfectDodgeCooldownReduction');
    bulletTimeDurationBonus += num('bulletTimeDurationBonus');
    guaranteedCritBonusDuration += num('guaranteedCritBonusDuration');

    if (num('parryRangeMult') > 0) parryRangeMult *= num('parryRangeMult');
    parryDamageBonus += num('parryDamageBonus');
    if (num('parrySplitCount') > 1) parrySplitCount = Math.max(parrySplitCount, num('parrySplitCount'));
    if (bool('parryExplosion')) parryExplosion = true;
    if (bool('parryResetDash')) parryResetDash = true;
    parryNextStrikeBonus += num('parryNextStrikeBonus');
    parryHeal += num('parryHeal');
    parryUltBonus += num('parryUltBonus');
    parryStyleBoost += num('parryStyleBoost');
    parryDodgeLightning += num('parryDodgeLightning');

    if (num('burrowCooldownMult') > 0) burrowCooldownMult *= num('burrowCooldownMult');
    if (num('burrowSpeedMult') > 0) burrowSpeedMult *= num('burrowSpeedMult');
    burrowRadiusBonus += num('burrowRadiusBonus');
    if (num('burrowRadiusMult') > 0) burrowRadiusMult *= num('burrowRadiusMult');
    burrowDamageBonus += num('burrowDamageBonus');
    if (num('burrowDamageMult') > 0) burrowDamageMult *= num('burrowDamageMult');
    if (bool('burrowLavaPool')) burrowLavaPool = true;
    burrowLightningStrikes += num('burrowLightningStrikes');
    burrowLightningDamage = Math.max(burrowLightningDamage, num('burrowLightningDamage'));
    if (bool('burrowRefundDash')) burrowRefundDash = true;
    burrowFreezeDuration = Math.max(burrowFreezeDuration, num('burrowFreezeDuration'));
    burrowShieldGain += num('burrowShieldGain');
    if (bool('burrowAftershock')) burrowAftershock = true;
    burrowShards += num('burrowShards');

    burnApply += num('burnApply');
    burnDpsBonus += num('burnDpsBonus');
    if (bool('burnDeathExplode')) burnDeathExplode = true;
    burnExplodeDamage += num('burnExplodeDamage');
    burnExplodeRadius = Math.max(burnExplodeRadius, num('burnExplodeRadius'));
    chainLightningBounces += num('chainLightningBounces');
    chainLightningDamage += num('chainLightningDamage');
    if (bool('plasmaDetonate')) plasmaDetonate = true;
    plasmaDamage += num('plasmaDamage');
    applyChillDuration = Math.max(applyChillDuration, num('applyChillDuration'));
    if (bool('frostShatter')) frostShatter = true;
    frostShatterDamage += num('frostShatterDamage');
    frostShatterRadius = Math.max(frostShatterRadius, num('frostShatterRadius'));
    bleedApply += num('bleedApply');
    bleedBurstDamage += num('bleedBurstDamage');
    critCrimsonLightning += num('critCrimsonLightning');

    ultDamageBonus += num('ultDamageBonus');
    ultChargeRateBonus += num('ultChargeRateBonus');
    critUltBonus += num('critUltBonus') + num('critUltChargeBonus');
    ultFireballs += num('ultFireballs');
    ultLightningCount += num('ultLightningCount');
    ultHeal += num('ultHeal');
    ultFrenzyDuration = Math.max(ultFrenzyDuration, num('ultFrenzyDuration'));

    if (num('enemyProjSpeedMult') > 0) enemyProjSpeedMult *= num('enemyProjSpeedMult');
    if (num('enemySpeedMult') > 0) enemySpeedMult *= num('enemySpeedMult');
    if (num('enemyHpMult') > 0) enemyHpMult *= num('enemyHpMult');
    if (num('enemyScaleMult') > 0) enemyScaleMult *= num('enemyScaleMult');
    enemyDeathExplode += num('enemyDeathExplode');
    enemyDeathExplodeRadius = Math.max(enemyDeathExplodeRadius, num('enemyDeathExplodeRadius'));
  };

  for (const id of player.activeBoons) {
    const boon = getBoonById(id);
    if (!boon) continue;
    applyEffectBag(boon.effects);
    elementWeights[boon.element] += boon.slot === 'attack' ? 3 : 1;
  }

  for (const id of player.activeDuos) {
    const duo = getDuoBoonById(id);
    if (!duo) continue;
    applyEffectBag(duo.effects);
    elementWeights[duo.elements[0]] += 2;
    elementWeights[duo.elements[1]] += 2;
  }

  for (const id of player.activeChaos) {
    const chaos = getChaosById(id);
    if (!chaos) continue;
    applyEffectBag(chaos.effects);
  }

  for (const id of player.weaponMods) {
    const mod = getWeaponModById(id);
    if (!mod) continue;
    applyEffectBag(mod.effects);
  }

  for (const id of player.activeRelics) {
    const relic = getRelicById(id);
    if (!relic) continue;
    applyEffectBag(relic.effects);
  }

  // Greed Fang gold-scaling damage bonus
  if (damagePer100Gold > 0 && player.gold > 0) {
    allDamageMult *= 1 + Math.floor(player.gold / 100) * damagePer100Gold;
  }

  // Eclipse Avatar ultimate frenzy buff
  const frenzyActive = player.ultActiveTimer > 0;
  if (frenzyActive) {
    attackSpeedBonus += 0.35;
    critChanceBonus += 0.35;
  }

  // Determine dominant visual element
  let primaryElement: ElementId | undefined;
  let maxWeight = 0;
  for (const el of ['ember', 'volt', 'frost', 'blood'] as ElementId[]) {
    if (elementWeights[el] > maxWeight) {
      maxWeight = elementWeights[el];
      primaryElement = el;
    }
  }

  const finalMaxHp = Math.max(40, Math.round((weapon.maxHp + maxHpBonus + player.bonusMaxHp) * maxHpMult));
  const finalDamageTakenMult = Math.max(0.35, (1 - Math.min(0.6, damageReduction)) * playerDamageTakenMult);
  const finalMeleeDamageMult = Math.max(0.4, (1 + meleeDamageBonus) * meleeDamageMult * allDamageMult);
  const finalAttackSpeedMult = Math.min(2.4, Math.max(0.6, (1 + attackSpeedBonus) * attackSpeedMult));
  const finalDashCooldown = Math.max(0.32, weapon.dashCooldown * Math.max(0.4, 1 - dashCooldownReduction));
  const finalPerfectDodgeCd = Math.max(0.45, 1.2 * Math.max(0.4, 1 - perfectDodgeCooldownReduction));

  return {
    slashWaveDamage,
    finisherMeteorDamage,
    dashPhantomDamage,
    finisherThunderDamage,
    orbitBladeCount,
    orbitBladeDamage,
    finisherIceDamage,
    killBats,
    batDamage,
    finisherWhirl,
    knockbackMult,
    boilingBloodDamage,
    superconductDamage,
    bloodCrystals,
    bloodCrystalDamage,
    whirlHeal,

    moveSpeed: Math.min(540, weapon.moveSpeed * (1 + moveSpeedBonus)),
    maxHp: finalMaxHp,
    damageTakenMult: finalDamageTakenMult,
    roomStartShield,
    roomClearHeal,
    killHeal,
    goldGainMult,

    meleeDamageMult: finalMeleeDamageMult,
    meleeRangeMult,
    attackSpeedMult: finalAttackSpeedMult,
    critChance: Math.min(0.95, Math.max(0.05, weapon.baseCritChance + critChanceBonus)),
    critMult: weapon.baseCritMult + critMultBonus,
    elementalDamageMult: elementalDamageMult * allDamageMult,
    allDamageMult,
    executeBonus,
    vsChillDamageBonus,
    thermalShockBonus,
    thermalPulseDamage,

    finisherWaveDamage,
    finisherWavePierce,
    finisherRangeMult,
    finisherPull,
    finisherDamageMult,
    hitDashRefund,
    killDashRefund,

    maxDashCharges: Math.min(6, weapon.maxDashCharges + extraDashCharges),
    dashSpeed: weapon.dashSpeed,
    dashDuration: weapon.dashDuration,
    dashCooldown: finalDashCooldown,
    dashFireTrail,
    fireTrailDamage: fireTrailDamage || 16,
    dashLightningDamage,
    dashFrostRing,
    dashKnivesCount,
    dashKnivesDamage: dashKnivesDamage || 16,
    dashBombDamage,
    dashBombRadius: dashBombRadius || 105,
    postDashDamageBonus,
    postDashCritBonus,
    perfectDodgeCooldown: finalPerfectDodgeCd,
    bulletTimeDuration: 0.28 * (1 + bulletTimeDurationBonus),
    guaranteedCritDuration: 3.5 + guaranteedCritBonusDuration,

    parryWindowBonus: weapon.parryWindowBonus,
    parryArcBonus: weapon.parryArcBonus,
    parryRangeMult,
    parryDamageMult: (1 + parryDamageBonus) * allDamageMult,
    parrySplitCount,
    parryExplosion,
    parryResetDash,
    parryNextStrikeBonus,
    parryHeal,
    parryUltBonus,
    parryStyleBoost,
    parryDodgeLightning,

    burrowCooldown: Math.max(0.9, weapon.burrowCooldown * burrowCooldownMult),
    burrowMaxDuration: weapon.burrowMaxDuration,
    burrowSpeed: weapon.burrowSpeed * burrowSpeedMult,
    burrowRadius: weapon.burrowRadius * (1 + burrowRadiusBonus) * burrowRadiusMult,
    burrowDamage: weapon.burrowDamage * (1 + burrowDamageBonus) * burrowDamageMult * allDamageMult,
    burrowStun: weapon.burrowStun,
    burrowLavaPool,
    burrowLightningStrikes,
    burrowLightningDamage: burrowLightningDamage || 32,
    burrowRefundDash,
    burrowFreezeDuration,
    burrowShieldGain,
    burrowAftershock,
    burrowShards,

    burnApply,
    burnDps: 8 + burnDpsBonus,
    burnDeathExplode,
    burnExplodeDamage: burnExplodeDamage || 42,
    burnExplodeRadius: burnExplodeRadius || 125,
    chainLightningBounces,
    chainLightningDamage,
    plasmaDetonate,
    plasmaDamage: plasmaDamage || 52,
    applyChillDuration,
    frostShatter,
    frostShatterDamage: frostShatterDamage || 44,
    frostShatterRadius: frostShatterRadius || 115,
    bleedApply,
    bleedBurstDamage: bleedBurstDamage || 48,
    critCrimsonLightning,

    ultDamage: weapon.ultDamage * (1 + ultDamageBonus) * allDamageMult,
    ultRadius: weapon.ultRadius,
    ultChargeRateMult: 1 + ultChargeRateBonus,
    critUltBonus,
    ultFireballs,
    ultLightningCount,
    ultHeal,
    ultFrenzyDuration,

    enemyProjSpeedMult,
    enemySpeedMult,
    enemyHpMult,
    enemyScaleMult,
    enemyDeathExplode,
    enemyDeathExplodeRadius: enemyDeathExplodeRadius || 135,

    primaryElement,
  };
}

export function countBoonStacks(activeBoons: string[], boonId: string): number {
  let count = 0;
  for (const id of activeBoons) {
    if (id === boonId) count++;
  }
  return count;
}

export function buildLiveBuildStats(
  player: PlayerState,
  computed?: ComputedPlayerStats,
): LiveBuildStats {
  const stats = computed ?? computePlayerStats(player);
  return {
    damageMult: Math.round(stats.meleeDamageMult * 1000) / 1000,
    attackSpeedMult: Math.round(stats.attackSpeedMult * 1000) / 1000,
    critChance: Math.round(stats.critChance * 1000) / 1000,
    critMult: Math.round(stats.critMult * 1000) / 1000,
    moveSpeed: Math.round(stats.moveSpeed),
    maxDashCharges: stats.maxDashCharges,
    damageReduction: Math.round((1 - stats.damageTakenMult) * 1000) / 1000,
    boonCount: player.activeBoons.length,
    duoCount: player.activeDuos.length,
    chaosCount: player.activeChaos.length,
    modCount: player.weaponMods.length,
    relicCount: player.activeRelics.length,
  };
}
