"use strict";(self.webpackChunk_N_E=self.webpackChunk_N_E||[]).push([[4947],{7507:(e,t,a)=>{a.d(t,{Nr:()=>s,c$:()=>function e(t,a=!1){if(g.has(t))return t;g.add(t);let r=t.onBeforeCompile,o=t.customProgramCacheKey(),n=t.clone,l=(e,o)=>{r.call(t,e,o),h(e,a)};return t.onBeforeCompile=l,t.customProgramCacheKey=()=>o+(t.onBeforeCompile===l?"":String(t.onBeforeCompile))+(a?"|fieldC":"|field"),t.clone=function(){return e(n.call(this),a)},t.needsUpdate=!0,t},cO:()=>h,cR:()=>_,e9:()=>i,mR:()=>v,ys:()=>l});var r=a(96810),o=a(36604);let n=new r.GYF(new Uint16Array(4),1,1,r.GWd,r.ix0);n.needsUpdate=!0;let l={uField:{value:n},uBox:{value:new r.IUQ(0,0,1,1)},uFieldOn:{value:0},uGain:{value:1.7},uNow:{value:0},uHero:{value:new r.Pq0},uCut:{value:0},uWall:{value:99},uFieldRim:{value:new r.Q1f(0)},uNight:{value:0},uBody:{value:new r.Pq0(1,1,1)},uFeet:{value:Array.from({length:20},()=>new r.IUQ)},uLamp:{value:Array.from({length:8},()=>new r.IUQ)},uLampC:{value:Array.from({length:8},()=>new r.Q1f(0))}};function i(e,t,a){let r=e.filter(e=>e.flame).sort((e,r)=>(e.x-t)**2+(e.z-a)**2-((r.x-t)**2+(r.z-a)**2));l.uLamp.value.forEach((e,t)=>{let a=r[t];if(!a)return e.set(0,0,0,0);e.set(a.x,a.y,a.z,a.power),l.uLampC.value[t].copy(a.color)})}function s(e,t,a){e.sort((e,r)=>(e.x-t)**2+(e.z-a)**2-((r.x-t)**2+(r.z-a)**2)),l.uFeet.value.forEach((t,a)=>{let r=e[a];r?t.set(r.x,r.y,r.z,r.r):t.set(0,0,0,0)})}let c=`
uniform sampler2D uField; uniform vec4 uBox; uniform float uFieldOn; uniform float uGain; uniform float uNow; uniform vec3 uHero; uniform float uCut; uniform float uWall; uniform vec3 uFieldRim; uniform vec3 uBody; uniform vec4 uLamp[8]; uniform vec3 uLampC[8]; uniform float uNight;
#ifndef FIELD_RISE
#define FIELD_RISE 1.
#endif
`,d=`#include <lights_fragment_maps>
#ifdef FIELD_BODY
if (uNight > 0.) reflectedLight.directSpecular += vec3(.16, .27, .46) * uNight * pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 2.5);
#endif
#if defined( RE_Direct ) && defined( RE_IndirectDiffuse )
if (uFieldOn > .5) {
  vec3 fw = cameraPosition + (-vViewPosition) * mat3(viewMatrix);
  vec3 fn = inverseTransformDirection(normal, viewMatrix);
  vec2 fp = (fw.xz + fn.xz * .5 - uBox.xy) * uBox.zw, fe = .85 * uBox.zw;
  vec3 fc = texture2D(uField, fp).rgb;
  const vec3 LW = vec3(.2126, .7152, .0722);
  float l0 = dot(fc, LW);
  float gx = dot(texture2D(uField, fp + vec2(fe.x, 0.)).rgb - texture2D(uField, fp - vec2(fe.x, 0.)).rgb, LW);
  float gz = dot(texture2D(uField, fp + vec2(0., fe.y)).rgb - texture2D(uField, fp - vec2(0., fe.y)).rgb, LW);
  vec3 fl = normalize(vec3(gx, 0., gz) / (l0 + .02) * 1.7 + vec3(0., .6, 0.));
  float flick = .93 + .07 * sin(uNow * 11. + fw.x * .7) * sin(uNow * 7.3 + fw.z * .9);
  vec3 lit = fc * uGain * flick * (FIELD_RISE);
  lit /= 1. + dot(lit, LW) * .22; // a wall right under its torch keeps its stone
  #ifdef FIELD_STONE
  lit *= mix(.46, 1.04, smoothstep(.04, .55, l0)); // the bays between flames fall dark, so each pool reads as a pool
  #endif
  float hd = distance(fw.xz, uHero.xz);
  directLight.direction = normalize((viewMatrix * vec4(fl, 0.)).xyz);
  directLight.color = lit * 1.9;
  directLight.visible = true;
  RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  irradiance += lit * .7;
  // a soft lantern round the hero: she and the floor she fights on read in any bay
  irradiance += vec3(.3, .27, .24) * exp(-hd * hd * .09) * step(abs(fw.y - uHero.y), 2.5);
  // people, beasts and loot: a soft edge on the side the light comes from, never an outline all round; none on flat water
  #ifndef FIELD_STONE
    float close = 1. - smoothstep(1., 2.4, hd); // the hero and whoever is on her: a warm key and a cool edge
    float edge = pow(1. - saturate(dot(geometryNormal, geometryViewDir)), 3.)
      * smoothstep(.1, .9, dot(geometryNormal, directLight.direction)) * (1. - smoothstep(.75, .97, fn.y));
    irradiance += (lit * 1.15 / (1. + dot(lit, LW) * .5) + uFieldRim * .3 + vec3(.42, .36, .3) * close) * uBody.x;
    reflectedLight.directSpecular += (uFieldRim * .14 + lit * .13 + vec3(.14, .17, .23) * close) * edge * uBody.y;
    irradiance *= uBody.z; reflectedLight.directDiffuse *= uBody.z; reflectedLight.directSpecular *= uBody.z;
  #else
    // wet stone glints: a soft knee, never a white patch
    reflectedLight.directSpecular /= 1. + reflectedLight.directSpecular * 9.;
    // and mirrors each flame as a streak running toward the eye; puddles sharp, damp flags a soft sheen
    float flat_ = smoothstep(.6, .85, fn.y) * clamp(l0 * 2.5, 0., 1.);
    if (flat_ > 0.) {
      float gloss = smoothstep(.8, .2, material.roughness);
      vec3 ev = normalize(cameraPosition - fw), mr = reflect(-ev, normalize(mix(fn, vec3(0., 1., 0.), .55))), shine = vec3(0.);
      float sharp = mix(50., 420., gloss);
      for (int i = 0; i < 8; i++) {
        if (uLamp[i].w <= 0.) continue;
        vec3 to = uLamp[i].xyz - fw; float d2 = dot(to, to);
        vec3 off = mr - to * inversesqrt(d2); off.y *= .3;
        shine += uLampC[i] * uLamp[i].w * exp(-dot(off, off) * sharp) / (1. + d2 * .045);
      }
      shine *= flat_ * flick * mix(.14, .5, gloss);
      reflectedLight.directSpecular += shine / (1. + dot(shine, LW) * 2.2);
    }
    #ifdef FIELD_PUDDLE
    // standing water also holds the pale openings overhead, strongest toward the far end of the room
    float graze = pow(1. - saturate(dot(normalize(cameraPosition - fw), fn)), 3.);
    reflectedLight.directSpecular += uFieldRim * smoothstep(.85, .97, fn.y) * smoothstep(.65, .2, material.roughness) * (.004 + .07 * graze);
    #endif
  #endif
  #if defined( RE_IndirectSpecular )
    // the env map is a studio room: mirrored in puddles its lamps read as grey blobs and an outline round limbs
    radiance = mix(radiance, iblIrradiance * RECIPROCAL_PI * .6, .85);
    radiance *= clamp(.06 + l0 * uGain * .45 * (FIELD_RISE), 0., .85);
    iblIrradiance *= clamp(.2 + l0 * uGain, 0., 1.4);
    #ifndef FIELD_STONE
      iblIrradiance *= uBody.z; // the env map also fills the diffuse: scaled with the rest
    #endif
  #endif
}
#endif`,f=`#include <clipping_planes_fragment>
float tbCut = 1.;
if (uCut > .5) {
  vec3 fw = (vec4(-vViewPosition, 0.) * viewMatrix).xyz + cameraPosition;
  vec2 to = uHero.xz - cameraPosition.xz, dir = to / max(length(to), .001), rel = fw.xz - uHero.xz;
  float near = -dot(rel, dir), side = abs(rel.x * dir.y - rel.y * dir.x), over = fw.y - (uHero.y - .2), lens = length(vViewPosition);
  if ((near > .35 && side < 1.1) || near > uWall) {
    if (over > 0.) discard;
    tbCut = mix(1., .25, smoothstep(-.3, -.05, over));
  }
  if (lens < 1.2) discard;
  tbCut *= mix(.35, 1., smoothstep(1.2, 3.6, lens));
}`,m=`#include <clipping_planes_fragment>
if (uCut > .5) {
  float hl = length((viewMatrix * vec4(uHero, 1.)).xyz);
  if (hl > 7. && length(vViewPosition) < hl * .55 && (vec4(-vViewPosition, 0.) * viewMatrix).y + cameraPosition.y > uHero.y + 1.5) discard;
#ifdef FIELD_STONE
  // the lens is in stone: the rock dressing on the walls (basalt columns, bark, salt) goes with them; treads and tops stay
  if (uWall < 99.) {
    vec3 fw = (vec4(-vViewPosition, 0.) * viewMatrix).xyz + cameraPosition;
    vec2 to = uHero.xz - cameraPosition.xz;
    float near = -dot(fw.xz - uHero.xz, to / max(length(to), .001));
    vec3 face = normalize(cross(dFdx(vViewPosition), dFdy(vViewPosition)));
    if (near > uWall && fw.y > uHero.y - .2 && abs((vec4(face, 0.) * viewMatrix).y) < .7) discard;
  }
#endif
}`,u=`#ifdef TONE_MAPPING
if (uFieldOn > .5) {
  float dl = dot(gl_FragColor.rgb, vec3(.2126, .7152, .0722));
  if (dl < .16) gl_FragColor.rgb *= min(1.5, pow(max(dl, 1e-4) / .16, -.17));
}
#endif
#include <tonemapping_fragment>`;function h(e,t=!1){Object.assign(e.uniforms,l),e.skinning&&!e.fragmentShader.includes("#define FIELD_BODY")&&(e.fragmentShader="#define FIELD_BODY\n"+e.fragmentShader),!e.fragmentShader.includes("uniform sampler2D uField")&&(e.fragmentShader=e.fragmentShader.replace("#include <common>","#include <common>\n"+c).replace("#include <lights_fragment_maps>",d).replace("#include <tonemapping_fragment>",u),e.fragmentShader=e.fragmentShader.replace("#include <clipping_planes_fragment>",t?f:m),t&&(e.fragmentShader=e.fragmentShader.replace("#include <dithering_fragment>","#include <dithering_fragment>\ngl_FragColor.rgb *= tbCut;")))}let g=new WeakSet,p={wall:[1.9,9],brazier:[2.7,10.5],candles:[.55,4.5]};function _(e,t){let{grid:a}=e,n=o.W,l=0,i=o.D,s=0;for(let e=0;e<o.D;e++)for(let t=0;t<o.W;t++)a[e*o.W+t]!==o.I$&&(t<n&&(n=t),t>l&&(l=t),e<i&&(i=e),e>s&&(s=e));l<n&&(n=l=i=s=0),n-=2,i-=2,l+=3,s+=3;let c=o.OX+n,d=o.OZ+i,f=(l-n)/.5,m=(s-i)/.5,u=new Float32Array(f*m*4),h=(e,t)=>{let r=Math.floor(e-o.OX),n=Math.floor(t-o.OZ);return r<0||n<0||r>=o.W||n>=o.D||a[n*o.W+r]===o.I$},g=e.torches.filter(e=>e.lit).map(e=>({x:e.x,y:e.y,z:e.z,color:t.cast??t.fire,flame:t.fire,power:p[e.kind][0]*t.power,range:p[e.kind][1],soft:.34,warm:.06})),_=(t,a,r,n)=>{let l,i;t&&g.push({x:t.x,y:(l=t.x,i=t.z,(e.high[Math.floor(i-o.OZ)*o.W+Math.floor(l-o.OX)]||0)+4),z:t.z,color:a,power:r,range:n,soft:.05,warm:.08})};if(_(e.boss,t.moon,1.3,13),_(e.font,t.moon,.9,8),_(e.altar,t.accent,.8,9),t.key)for(let a of e.rooms??[])"entry"!==a.kind&&"boss"!==a.kind&&_(a,t.key,1.25,Math.min(14,.8*Math.max(a.w,a.d)));if(_(e.rooms?.[0],t.moon,.9,9),t.lava)for(let r=i+2;r<s;r+=4)for(let i=n+2;i<l;i+=4)a[r*o.W+i]===o.Ue&&g.push({x:o.OX+i+.5,y:e.high[r*o.W+i]-2,z:o.OZ+r+.5,color:0xff4a10,power:.4*t.lava,range:6,soft:.13,warm:0});let v=new r.Q1f,x=new r.Q1f(1,.8,.58);for(let e of g){v.setHex(e.color).lerp(x,e.warm);let t=e.range,a=2.5*e.power;for(let r=Math.max(0,Math.floor((e.z-t-d)/.5));r<Math.min(m,(e.z+t-d)/.5);r++)for(let o=Math.max(0,Math.floor((e.x-t-c)/.5));o<Math.min(f,(e.x+t-c)/.5);o++){let n=d+(r+.5)*.5,l=c+(o+.5)*.5-e.x,i=n-e.z,s=l*l+i*i;if(s>=t*t)continue;let m=Math.ceil(Math.sqrt(s)/.7),g=0;for(let t=1;t<m&&g<2;t++)h(e.x+l*t/m,e.z+i*t/m)&&g++;if(g>1)continue;let p=1-s/(t*t),_=a*p*p/(1+s*e.soft)*(g?.6:1),x=(r*f+o)*4;u[x]+=v.r*_,u[x+1]+=v.g*_,u[x+2]+=v.b*_}}for(let t=0;t<m;t++)for(let a=0;a<f;a++){let r=c+(a+.5)*.5,n=d+(t+.5)*.5,l=(t*f+a)*4;if(h(r,n))continue;let i=9;for(let e=-1;e<=1;e++)for(let t=-1;t<=1;t++){if(!t&&!e||!h(r+t,n+e))continue;let a=Math.floor(r-o.OX)+o.OX+t,l=Math.floor(n-o.OZ)+o.OZ+e;i=Math.min(i,Math.hypot(Math.max(a-r,0,r-a-1),Math.max(l-n,0,n-l-1)))}for(let t of e.pillars)i=Math.min(i,Math.hypot(t.x-r,t.z-n)-.7*t.s);u[l+3]=Math.max(0,Math.min(1,i/1.6))}let w=new Uint16Array(u.length);for(let e=0;e<u.length;e++)w[e]=r.GxU.toHalfFloat(Math.min(60,u[e]));let b=new r.GYF(w,f,m,r.GWd,r.ix0);b.magFilter=b.minFilter=r.k6q,b.needsUpdate=!0;let y=g.map(e=>({x:e.x,y:e.y,z:e.z,color:new r.Q1f(e.flame??e.color),power:e.power,flame:void 0!==e.flame}));return{map:b,box:new r.IUQ(c,d,1/(.5*f),1/(.5*m)),rim:new r.Q1f(t.moon).lerp(x,.45),lamps:y,dispose:()=>b.dispose()}}function v(e){l.uField.value=e?.map??n,e&&(l.uBox.value.copy(e.box),l.uFieldRim.value.copy(e.rim)),l.uFieldOn.value=+!!e,e||(l.uCut.value=0)}},24947:(e,t,a)=>{let r,o;a.r(t),a.d(t,{CATALOG_MODELS:()=>_,ITEM_MODEL_NAMES:()=>v,canvasTexture:()=>C,glowTexture:()=>M,itemModelUrl:()=>x,loadAssets:()=>k,loadedTextures:()=>S,markShared:()=>y,smokeTexture:()=>F,wetTimber:()=>b});var n=a(60438),l=a(96810),i=a(89334),s=a(94667),c=a(42968),d=a(90657),f=a(7507);let m=["sovereign","amana","villager","expedition","caravel","caravel-lod","launch","canoe","bohio","bohio-ruin","temple","stall","column","fire","pier"],u=["banana","tree","fern","frond","grassTuft"],h=["woven","woven-normal","woven-rough","woven-metal","linen","linen-normal","sand","sand-normal","sand-rough","rock","rock-normal","rock-rough","grass","grass-normal","sky-day","sky-gold","sky-storm","sea","flow","waves","foam","caustics","cloud-noise","detail-normal","bark","barkNormal","palm-bark-rough","limestone","limestone-normal","limestone-rough","canopy","court-albedo","court-normal","court-rough","court-ao"],g=["canoe","launch","caravel","caravel-lod"],p={CampWood:["bark",1.7,1],CampBark:["bark",1.3,1],Stave:["bark",2.2,1],Walnut:["bark",2.6,.8],ChestWood:["bark",2.4,1],Thatch:["bark",1.5,.9],ThatchDark:["bark",1.5,.9],YucaStem:["bark",3,.7],DenRock:["rock",.33,1],Limestone:["rock",.7,1],LimestoneDark:["rock",.7,1],Soil:["rock",.9,.8],Clay:["rock",1.6,.5],Canvas:["woven",3,.9,0x9a8c6e],TentShade:["woven",3,.9,7300431],FlagWhite:["woven",3.4,.7,0xb5ad98],Crimson:["woven",3.4,.7],Rope:["woven",5,.6]},_=new Set(`
  o_buckler o_tideshield o_coralguard h_cap h_hood c_jerkin c_coat g_hand_wrap g_grip g_lodestone b_hide b_sea_leather b_surf a_shell
  a_tooth r_brass r_coral r_ember w_tidecall_2 w_tidecall_3 w_tidecall_4 w_tidecall_5 w_macana_2 w_macana_3 w_macana_4 w_macana_5
  w_azagaya_2 w_azagaya_3 w_azagaya_4 w_azagaya_5 w_guayacan_2 w_guayacan_3 w_guayacan_4 w_guayacan_5 w_pedernal_2 w_pedernal_3 w_pedernal_4
  w_pedernal_5 w_atlatl_2 w_atlatl_3 w_atlatl_4 w_atlatl_5 w_toledo_2 w_toledo_3 w_toledo_4 w_toledo_5 off_shield_3 off_shield_4
  off_shield_5 off_buckler_2 off_buckler_3 off_buckler_4 off_buckler_5 off_totem_1 off_totem_3 off_totem_4 off_totem_5 helm_cloth_2
  helm_cloth_4 helm_cloth_5 helm_hide_2 helm_hide_3 helm_hide_4 helm_hide_5 helm_plate_1 helm_plate_3 helm_plate_4 helm_plate_5
  chest_cloth_1 chest_cloth_2 chest_cloth_3 chest_cloth_4 chest_cloth_5 chest_hide_3 chest_hide_4 chest_hide_5 chest_plate_2 chest_plate_4
  chest_plate_5 gloves_cloth_2 gloves_cloth_4 gloves_cloth_5 gloves_hide_2 gloves_hide_3 gloves_hide_4 gloves_hide_5 gloves_plate_1
  gloves_plate_3 gloves_plate_4 gloves_plate_5 legs_cloth_1 legs_cloth_2 legs_cloth_3 legs_cloth_4 legs_cloth_5 legs_hide_1 legs_hide_2
  legs_hide_3 legs_hide_4 legs_hide_5 legs_plate_1 legs_plate_2 legs_plate_3 legs_plate_4 legs_plate_5 boots_cloth_2 boots_cloth_3
  boots_cloth_4 boots_cloth_5 boots_hide_4 boots_hide_5 boots_plate_1 boots_plate_2 boots_plate_3 boots_plate_4 boots_plate_5 a_feather
  a_guanin_disc a_jaguar_fang a_cemi a_sunstone a_storm_eye a_ancestor r_shell r_bone r_obsidian r_pearl r_guanin r_serpent r_sun r_ancestor
  tidewarden_gauntlets undertow_blade sunfire_crown stormwake_cloak ironclad_bulwark pedernal_stealth_gloves tide_pilot_compass
  ledger_of_the_drowned gavel_solar_shockwave salt_baron_oar fray_toribio_mask feintmaster_sabre tidepath_shell reefcaller_staff
  hurakan_spindle jawbreaker_macana ceiba_heartmaul hutia_fang_azagaya wavepiercer_azagaya windstring_bow obsidian_veilblade areito_sting
  sunthrower_atlatl noonday_serpent hidalgos_bane last_word_sabre thornback_aegis bulwark_cemi waspsting_buckler whispering_zemi
  jaguar_skull_mask rite_keepers_crown conquistador_morion last_breath_cuirass ceiba_shade_coat behique_mending_robe snakehandler_grips
  tidebreaker_fists tide_scribe_gloves reed_dancer_leggings immovable_greaves rising_tide_wraps last_stand_chausses wavewalker_boots
  ironfoot_stompers chain_runner_sandals stalker_quietstep eye_of_hurakan jaguar_fang_talisman far_sky_feather guanin_sun_disc
  cemi_of_whispers slipknot_ring unbroken_ring tidepool_pearl_ring ancestor_bones_ring u2_heartwood u2_longshadow u2_stormguaya u2_sevencuts
  u2_noonmaker u2_drownedchoir u2_tidecutter u2_firstbatey u2_eldermantle u2_longcrossing u2_stormhands u2_gildedvisor m_conchheart
  m_sunbreaker m_stormcrown m_unbroken m_tidemaker m_firstcanoe
  halfmoon_guanin squall_glass reefhunters_bib little_canoa banked_ember red_reef_crown deepwater_claw war_fotuto
  cowrie_band cowrie_vest cowrie_bracers cowrie_skirt farreef_shawl noonray_diadem blackglass_cuirass redsurf_warskirt guanin_breakers
  moonwake_crescent squallglass_macana canoebreaker_macana boneshoal_club redreef_fork emberglass_tooth redplume_warbow dawnfire_atlatl
`.trim().split(/\s+/)),v={...Object.fromEntries([..._].map(e=>[e,e])),w_tidecall:"tidecall-staff",w_macana:"macana-obsidian",w_azagaya:"azagaya-harpoon",w_guayacan:"guayacan-bow",w_pedernal:"pedernal-dagger",w_atlatl:"sunfire-atlatl",w_toledo:"toledo-sabre",rearhook_azagaya:"sovereign-glaive",o_targe:"shield-chimalli",h_helm:"helm-ironclad-morion",h_crown:"helm-sun-crown",c_mail:"chest-jaguar-cuirass",c_breaker:"chest-reef-mantle",g_gauntlet:"gloves-coral-bracers",b_sandal:"boots-wind-sandals",a_pearl:"amulet-zemi-heart",r_jade:"ring-serpent-jade",orb_transmute:"orb-tide-transmute",orb_chaos:"orb-obsidian-chaos",orb_exalt:"orb-solar-exalt",orb_ancestral:"orb-ceniza-vaal",reef_fish:"reef_fish",guava:"guava",bread:"bread",leaf:"leaf",salve:"salve",yuca:"yuca",cord:"cord",wood:"wood",shard:"shard",jade:"jade",conch:"conch",shell:"shell",pearl:"pearl",part:"part",sail:"sail",charm:"charm",knot:"knot",sunbird:"sunbird",tonic:"tonic",bone_key:"bone_key"},x=e=>Object.hasOwn(v,e)?`/aaa-native-resistance-game/items/models/${v[e]}.glb`:void 0,w=!1,b=e=>{e.vertexShader="varying float wetY;\n"+e.vertexShader.replace("#include <project_vertex>","#include <project_vertex>\nwetY = (modelMatrix * vec4(transformed, 1.0)).y;"),e.fragmentShader="varying float wetY;\n"+e.fragmentShader.replace("#include <roughnessmap_fragment>","#include <roughnessmap_fragment>\nroughnessFactor = mix(.28, roughnessFactor, smoothstep(.08, 1.35, wetY));\ndiffuseColor.rgb *= 1.0 - .3 * (1.0 - smoothstep(.05, .6, wetY));")};function y(e){"userData"in e&&e.userData&&(e.userData.sharedAsset=!0),e instanceof l.B69&&e.traverse(e=>{(e instanceof l.eaF||e instanceof l.ONl||e instanceof l.N1A||e instanceof l.kxk)&&(e.geometry&&(e.geometry.userData.sharedAsset=!0),Array.isArray(e.material)?e.material.forEach(e=>e.userData.sharedAsset=!0):e.material&&(e.material.userData.sharedAsset=!0))})}let S=()=>r?.textures;function k(e,t=navigator.hardwareConcurrency<=2){if(r&&w===t)return Promise.resolve(r);if(o?.compact!==t){let e={compact:t,at:0,heard:[]};e.load=z(t=>{for(let a of(e.at=t,e.heard))a(t)},t);let a=()=>{o===e&&(o=void 0)};e.load.then(a,a),o=e}return o.heard.push(e),o.at&&e(o.at),o.load}async function z(e,t){let a,o,_,v,x,S,k,z,C,M,F,P=new i.GLTFLoader().setMeshoptDecoder(s.MeshoptDecoder),D=new l.Tap,L={},A={},I={},E=0,N=m.length+h.length+u.length+10+(t?0:g.length),$=()=>e(++E/N);await Promise.all([P.loadAsync(`/aaa-native-resistance-game/models/palm-house${t?"-lod":""}.glb`).then(e=>{z=e.scene,$()}),P.loadAsync(`/aaa-native-resistance-game/models/island-craft${t?"-lod":""}.glb`).then(e=>{v=e.scene,$()}),P.loadAsync(`/aaa-native-resistance-game/models/foe-arms${t?"-lod":""}.glb`).then(e=>{(x=e.scene).traverse(e=>{e instanceof l.eaF&&(e.castShadow=e.receiveShadow=!0)}),$()}),P.loadAsync(`/aaa-native-resistance-game/models/troop-kit${t?"-lod":""}.glb`).then(e=>{(a=e.scene).traverse(e=>{e instanceof l.eaF&&(e.castShadow=e.receiveShadow=!0)})}).catch(e=>console.warn("troop-kit not loaded; troops keep their foe-arms",e)).finally($),P.loadAsync("/aaa-native-resistance-game/models/frontier-kit.glb").then(e=>{(o=e.scene).traverse(e=>{e instanceof l.eaF&&(e.castShadow=e.receiveShadow=!0)})}).catch(e=>console.warn("frontier-kit not loaded; the free-roam sites keep only their huts and fires",e)).finally($),P.loadAsync("/aaa-native-resistance-game/models/village-props.glb").then(e=>{_=e.scene}).catch(e=>console.warn("village-props not loaded; villagers work empty-handed",e)).finally($),P.loadAsync("/aaa-native-resistance-game/models/araya.glb").then(e=>{S=e.scene,$()}),D.loadAsync("/aaa-native-resistance-game/textures/araya-craft.webp").then(e=>{k=e,e.flipY=!1,e.colorSpace=l.er$,e.anisotropy=t?2:8,$()}),P.loadAsync("/aaa-native-resistance-game/models/court-brazier.glb").then(e=>{C=e.scene,$()}),P.loadAsync("/aaa-native-resistance-game/models/court-stele.glb").then(e=>{M=e.scene,$()}),...t?[]:[Promise.all(n.bZ.map(async e=>[e,(0,n.N2)((await P.loadAsync(`/aaa-native-resistance-game/props/scan/${e}.glb`)).scene,e)])).then(e=>{F=Object.fromEntries(e)}).catch(e=>console.warn("scans not loaded; boulders stay procedural",e))],...m.map(async e=>{let a=t&&["sovereign","amana","villager","expedition","fire","caravel"].includes(e)?"-lod":"";L[e]=(await P.loadAsync(`/aaa-native-resistance-game/models/${e}${a}.glb`)).scene,$()}),...g.filter(()=>!t).map(async e=>{I[e]=(await P.loadAsync(`/aaa-native-resistance-game/models/${e}-refit.glb`)).scene,$()}),...[...h,...u].map(async e=>{if(t&&("flow"===e||"waves"===e||e.startsWith("linen")))return $();let a=e.startsWith("sky-"),r=a||u.includes(e)?".webp":".jpg",o=a?e.replace("-","/"):"bark"===e?"palm-bark":"barkNormal"===e?"palm-bark-normal":e,n=await D.loadAsync(`/aaa-native-resistance-game/textures/${o}${r}`);"sea"===e||"flow"===e||"waves"===e||"barkNormal"===e||"foam"===e||"caustics"===e||"cloud-noise"===e||e.includes("-normal")||e.includes("-rough")||e.includes("-ao")||e.includes("-metal")||(n.colorSpace=l.er$),(e.startsWith("woven")||e.startsWith("linen"))&&(n.flipY=!1),e.startsWith("woven")||u.includes(e)||(n.wrapS=n.wrapT=l.GJx),n.anisotropy="sea"===e||t?2:8,a&&(n.wrapT=l.ghU,n.generateMipmaps=!1,n.minFilter=l.k6q,n.anisotropy=1),A[e]=n,$()})]);let B=(e={})=>{let a=t?new l._4j({map:A.woven,normalMap:A["woven-normal"],normalScale:new l.I9Y(e.normalScale??.82,e.normalScale??.82),roughnessMap:A["woven-rough"],metalnessMap:A["woven-metal"],roughness:e.roughness??1,metalness:e.metalness??1,vertexColors:!0,side:l.$EB,envMapIntensity:e.env??.85}):new l.uSd({map:A.woven,normalMap:A["woven-normal"],normalScale:new l.I9Y(e.normalScale??.95,e.normalScale??.95),roughnessMap:A["woven-rough"],metalnessMap:A["woven-metal"],roughness:e.roughness??1,metalness:e.metalness??1,vertexColors:!0,side:l.$EB,envMapIntensity:e.env??.95,sheen:e.sheen??0,sheenRoughness:e.sheenRough??.65,sheenColor:new l.Q1f(e.sheenColor??0xffe4c4),clearcoat:e.clearcoat??0,clearcoatRoughness:.38});return e.emissiveEmbers&&(a.onBeforeCompile=e=>{e.fragmentShader=e.fragmentShader.replace("#include <emissivemap_fragment>",`#include <emissivemap_fragment>
          #ifdef USE_COLOR
            float ember = smoothstep(0.32, 0.72, vColor.r - vColor.b * 2.2) * smoothstep(0.08, 0.38, vColor.r - vColor.g * 0.65);
            totalEmissiveRadiance += vColor.rgb * ember * 2.35;
          #endif`)},a.customProgramCacheKey=()=>"atlas-ember-pbr"),a},O=B({normalScale:1.08,env:.88,emissiveEmbers:!0}),W=B({normalScale:.96,env:.82}),R=B({normalScale:.92,env:.95,clearcoat:.12}),T=B({normalScale:1.05,env:.7,emissiveEmbers:!0}),j=t?null:await D.loadAsync("/aaa-native-resistance-game/textures/weave.jpg").then(e=>(e.colorSpace=l.er$,e.wrapS=e.wrapT=l.GJx,e.anisotropy=8,e)),Y=B({normalScale:.62,env:.92,sheen:.38,sheenRough:.62,sheenColor:0xffd7b0});t||(Y.onBeforeCompile=e=>{for(let t of["color_fragment","normal_fragment_maps","lights_physical_fragment","lights_fragment_end","emissivemap_fragment"])if(!e.fragmentShader.includes(`#include <${t}>`))throw Error("peopleMat: no "+t);e.uniforms.threadScan={value:j},e.uniforms.poreScan={value:A["detail-normal"]},e.vertexShader="varying vec3 bodyP; varying vec3 bodyN;\n"+e.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nbodyP = position; bodyN = normal;"),e.fragmentShader=("uniform sampler2D threadScan, poreScan;\nvarying vec3 bodyP; varying vec3 bodyN;\nfloat bareSkin = 0., cropHair = 0., thread = 1., pore = 0., warm = 0.;\n"+e.fragmentShader).replace("#include <color_fragment>",`#include <color_fragment>
          vec2 thUv = vMapUv * 46., tile = floor(vMapUv * 4.);
          float plain = step(tile.x + tile.y * 4., .5), near = smoothstep(6., 1.5, length(vViewPosition));
          thread = texture2D(threadScan, thUv).g / .4 * .7 + texture2D(threadScan, thUv * 3.7).g / .4 * .3;
          thread = 1. + (thread - 1.) * (1. + .5 * near);
          warm = smoothstep(.05, .22, diffuseColor.r - diffuseColor.b);
          bareSkin = plain * warm * smoothstep(.62, .34, diffuseColor.r);
          cropHair = plain * (1. - smoothstep(.022, .06, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b))));
          diffuseColor.rgb *= mix(clamp(thread, .5, 1.55), 1., max(bareSkin, cropHair));
          // the atlas paints skin a flat orange: living brown skin is less saturated, with the red kept
          float orange = smoothstep(.10, .34, diffuseColor.r - diffuseColor.b) * smoothstep(1.15, 1.6, diffuseColor.r / max(diffuseColor.g, .01));
          float skL = dot(diffuseColor.rgb, vec3(.2126, .7152, .0722));
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(skL), diffuseColor.rgb, .74) * vec3(.80, .71, .66), orange);
          // pores and uneven blood under the skin, laid from three sides in the body's rest pose
          vec3 bw = pow(abs(normalize(bodyN)), vec3(4.)); bw /= max(.0001, bw.x + bw.y + bw.z);
          vec3 bp = bodyP * 5.5;
          vec2 pd = texture2D(poreScan, bp.zy).rg * bw.x + texture2D(poreScan, bp.xz).rg * bw.y + texture2D(poreScan, bp.xy).rg * bw.z;
          pore = (pd.x + pd.y - 1.) * bareSkin * smoothstep(8., 2., length(vViewPosition));
          float blood = texture2D(poreScan, bodyP.xy * .45 + bodyP.z * .31).r - .5;
          diffuseColor.rgb *= (1. + pore * .2) * mix(vec3(1.), vec3(1.14, .9, .86), clamp(blood * 1.6, -.5, .7) * bareSkin);
          diffuseColor.rgb *= mix(1., .55, cropHair);`).replace("#include <emissivemap_fragment>","#include <emissivemap_fragment>\ntotalEmissiveRadiance *= 1. - .9 * cropHair;").replace("#include <normal_fragment_maps>",`#include <normal_fragment_maps>
          vec2 thD = vec2(dFdx(thread), dFdy(thread)) * smoothstep(6., 1.2, length(vViewPosition)) * .26 * (1. - max(bareSkin, cropHair));
          thD += vec2(dFdx(pore), dFdy(pore)) * .16;
          normal = normalize(normal - vec3(thD, 0.));`).replace("#include <lights_physical_fragment>",`
          float oil = smoothstep(.05, .8, normalize(bodyN).y);
          roughnessFactor = mix(roughnessFactor, mix(.54, .37, oil) - pore * .3, bareSkin * .92);
          roughnessFactor = mix(roughnessFactor, .42, cropHair);
          #include <lights_physical_fragment>
          material.specularColor *= 1. - .5 * cropHair; material.specularF90 *= 1. - .82 * cropHair;
          #ifdef USE_SHEEN
            material.sheenColor *= (1. - bareSkin) * (1. - cropHair);
          #endif`).replace("#include <lights_fragment_end>",`#include <lights_fragment_end>
          float facing = saturate(dot(normal, normalize(vViewPosition)));
          float rimN = pow(1. - facing, 2.8);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * vec3(1.15, .62, .38) * warm * (1. - metalnessFactor) * (.10 + .24 * rimN) * (1. - .6 * bareSkin);
          // loose fibres catch the light round the edge of cloth
          float fibre = (1. - bareSkin) * (1. - cropHair) * (1. - metalnessFactor) * clamp(thread, .5, 1.6) * pow(1. - facing, 3.2);
          reflectedLight.indirectDiffuse += diffuseColor.rgb * fibre * .5;
          #if NUM_DIR_LIGHTS > 0
            float toSun = dot(normal, directionalLights[0].direction);
            vec3 sunC = directionalLights[0].color;
            // light that enters skin leaves it red, just past the shadow line
            float past = clamp((toSun + .45) / 1.45, 0., 1.) - saturate(toSun);
            reflectedLight.directDiffuse += diffuseColor.rgb * sunC * RECIPROCAL_PI * past * vec3(.95, .26, .1) * bareSkin * .8;
            reflectedLight.directDiffuse += diffuseColor.rgb * sunC * fibre * saturate(toSun + .6) * .3;
            reflectedLight.indirectDiffuse *= mix(vec3(1.), mix(vec3(.82, .86, 1.04), vec3(1.05, 1., .96), saturate(toSun * 1.6 + .2)), bareSkin);
            reflectedLight.directDiffuse += sunC * pow(1. - facing, 4.) * saturate(toSun + .35) * vec3(.05, .032, .022) * bareSkin;
            // a ring of shine round cropped black hair
            float ha = dot(normalize(mat3(viewMatrix) * vec3(0., 1., 0.) + normal * .15), normalize(normalize(vViewPosition) + directionalLights[0].direction));
            reflectedLight.directSpecular += sunC * pow(max(0., 1. - ha * ha), 36.) * vec3(.03, .028, .03) * cropHair * saturate(toSun * .6 + .4);
          #endif`)},Y.customProgramCacheKey=()=>"people-skin-30c");let H=(e,t=.36,a=.33)=>{let r=e.getAttribute("position"),o=e.getAttribute("normal");if(!r||!o)return;let n=new Float32Array(2*r.count);for(let e=0;e<r.count;e++){let l=Math.abs(o.getX(e))>.64,i=Math.abs(o.getY(e))>.64;n[2*e]=(l?r.getZ(e):r.getX(e))*t,n[2*e+1]=(i?r.getZ(e):r.getY(e))*a}e.setAttribute("uv",new l.THS(n,2))};if(m.forEach(e=>L[e].traverse(a=>{if(a instanceof l.eaF){for(let e of Object.values(a.material))e instanceof l.gPd&&(e.anisotropy=t?2:8);if(t||"amana"!==e&&"villager"!==e&&"expedition"!==e&&("sovereign"!==e||/Watch|Lintel/.test(a.name))||(0,c.yP)(a.geometry),"sovereign"===e){var r,o;let e=/Watch|Lintel/.test(a.name),n=/SunRelief/.test(a.name),i=/Shawl|Mantle/.test(a.name),s=/Hairfall|Crest/.test(a.name),c=/Ray|Heron|Sunbird|Storm/.test(a.name);e?(H(a.geometry,.36,.33),a.material=new l._4j({vertexColors:!0,side:l.$EB,map:A.rock,normalMap:A["rock-normal"],roughnessMap:A["rock-rough"],normalScale:new l.I9Y(.92,.92),roughness:.94,metalness:.04,envMapIntensity:.85,color:new l.Q1f(2.45,2.58,2.4)})):n?(H(a.geometry,.8,.8),a.material=new l.uSd({vertexColors:!0,side:l.$EB,normalMap:A["detail-normal"],normalScale:new l.I9Y(.42,.42),roughness:.44,metalness:.52,envMapIntensity:1.25,clearcoat:.14})):i?(a.material=t?new l._4j({vertexColors:!0,side:l.$EB,roughness:.82}):new l.uSd({vertexColors:!0,side:l.$EB,roughness:.84,metalness:.03,sheen:.72,sheenRoughness:.58,sheenColor:new l.Q1f(0xffcfa0),envMapIntensity:.75}),j&&(r=a.material,r.onBeforeCompile=e=>{e.uniforms.weaveScan={value:j},e.vertexShader="varying vec3 clothP;\n"+e.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nclothP = position;"),e.fragmentShader="varying vec3 clothP; uniform sampler2D weaveScan;\n"+e.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
        vec2 clUv = vec2(atan(clothP.x, clothP.z) * .95, clothP.y * 2.9) * 1.55;
        float clT = texture2D(weaveScan, clUv).g / .4, clF = texture2D(weaveScan, clUv * 2.9 + .3).g / .4;
        diffuseColor.rgb *= clamp(clT * .72 + clF * .28, .45, 1.6) * mix(vec3(1.), vec3(.94, 1., 1.05), clF - .5);`).replace("#include <normal_fragment_maps>",`#include <normal_fragment_maps>
        normal = normalize(normal - vec3(dFdx(clT), dFdy(clT), 0.) * .34 * smoothstep(7., 1.5, length(vViewPosition)));`)},r.customProgramCacheKey=()=>"woven-cloth-1")):s?(a.material=t?new l._4j({vertexColors:!0,side:l.$EB,roughness:.48}):new l.uSd({vertexColors:!0,side:l.$EB,roughness:.42,metalness:.06,sheen:.14,sheenRoughness:.35,sheenColor:new l.Q1f(6964786),envMapIntensity:.7}),t||((o=a.material).onBeforeCompile=e=>{for(let t of["roughnessmap_fragment","lights_physical_fragment","lights_fragment_end"])if(!e.fragmentShader.includes(`#include <${t}>`))throw Error("strandHair: no "+t);e.vertexShader="varying vec3 hairT; varying vec3 hairP;\n"+e.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nhairT = normalMatrix * vec3(.10, -.97, .20); hairP = position;"),e.fragmentShader="varying vec3 hairT; varying vec3 hairP; float bead = 0.;\n"+e.fragmentShader.replace("#include <roughnessmap_fragment>",`#include <roughnessmap_fragment>
        bead = smoothstep(.16, .3, max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)));
        roughnessFactor = mix(.6, .26, bead);
        diffuseColor.rgb *= mix(vec3(.36, .34, .39), vec3(1.), bead);`).replace("#include <lights_physical_fragment>",`#include <lights_physical_fragment>
        material.specularColor *= mix(.1, 1., bead); material.specularF90 *= mix(.03, 1., bead);
        #ifdef USE_SHEEN
          material.sheenColor *= bead;
        #endif`).replace("#include <lights_fragment_end>",`#include <lights_fragment_end>
        vec3 hV = normalize(vViewPosition);
        vec3 hT = normalize(normalize(hairT) + normal * .12), hT2 = normalize(normalize(hairT) - normal * .16);
        float aSky = dot(hT, normalize(hV + normalize(mat3(viewMatrix) * vec3(0., 1., .0))));
        // one band in the body's own space (metres from the skull), so it rides the braids instead of sparkling on every twist
        float bandY = (hairP.y + .13 - .022 * sin(hairP.x * 31. + hairP.z * 17.)) / .055, band = exp(-bandY * bandY) * (.35 + .65 * saturate(dot(normal, hV)));
        reflectedLight.indirectSpecular += (band * vec3(.022, .024, .034) + pow(max(0., 1. - aSky * aSky), 40.) * vec3(.002, .003, .006)) * (1. - bead);
        #if NUM_DIR_LIGHTS > 0
          vec3 hH = normalize(hV + directionalLights[0].direction);
          float a1 = dot(hT, hH), a2 = dot(hT2, hH), nl = saturate(dot(normal, directionalLights[0].direction)), wrapL = clamp(dot(normal, directionalLights[0].direction) * .6 + .4, 0., 1.);
          // how much of the sun reaches here, read back from the diffuse term: no highlight inside a cast shadow
          float open = clamp(dot(reflectedLight.directDiffuse, vec3(1.)) / max(1e-6, nl * dot(directionalLights[0].color * material.diffuseColor, vec3(1.)) * RECIPROCAL_PI), 0., 1.);
          open = mix(1., open, smoothstep(0., .25, nl));
          reflectedLight.directSpecular += (pow(max(0., 1. - a1 * a1), 140.) * vec3(.009, .009, .011) + pow(max(0., 1. - a2 * a2), 50.) * vec3(.004, .002, .001)) * directionalLights[0].color * wrapL * open * (1. - bead);
        #endif`)},o.customProgramCacheKey=()=>"strand-hair-30b")):a.material=new l._4j({vertexColors:!0,side:l.$EB,roughness:c?.36:.62,metalness:c?.18:.12,emissive:2002827*!!c,emissiveIntensity:.92*!!c,envMapIntensity:1})}else["amana","villager","expedition"].includes(e)?a.material=Y:"fire"===e?a.material=T:"temple"===e||"column"===e?a.material=O:"canoe"===e||"launch"===e||"caravel"===e||"caravel-lod"===e?a.material=R:a.material=W;a.castShadow=a.receiveShadow=!0}})),L.fire.add((0,d.Y)(new l.Pq0(0,.16,0),1.15,1.45,.9)),!t){R.onBeforeCompile=b,R.customProgramCacheKey=()=>"boat-wet-1";let e=R.clone();e.onBeforeCompile=e=>{b(e),e.vertexShader="varying float ownY;\n"+e.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\nownY = position.y;"),e.fragmentShader="varying float ownY;\n"+e.fragmentShader.replace("#include <color_fragment>",`#include <color_fragment>
        float ownRed = smoothstep(.5, .8, (diffuseColor.r - diffuseColor.g) / max(diffuseColor.r, .02)) * step(.03, diffuseColor.r) * smoothstep(10., 11.5, ownY);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.05, .2, .18), ownRed);`)},e.customProgramCacheKey=()=>"boat-own-2",A["linen-normal"].repeat.set(16,16);let t=new l.uSd({name:"linen",map:A.linen,normalMap:A["linen-normal"],roughness:.78,metalness:0,side:l.$EB,sheen:1,sheenRoughness:.85,sheenColor:new l.Q1f(0xffffff),envMapIntensity:.9});for(let a of g){let r=I[a];r.traverse(r=>{if(!(r instanceof l.eaF))return;let o=r.material.name;o.startsWith("Weathered cedar")?r.material=a.startsWith("caravel")?e:R:o.startsWith("Hand-stitched")&&(r.material=t),r.castShadow=r.receiveShadow=!0}),("canoe"===a||"launch"===a)&&(r.getObjectByName("Mast").scale.set(.6,1,.6),r.add(...L[a].clone().children))}}w=t;let U=new l._4j({map:k,normalMap:A["detail-normal"],normalScale:new l.I9Y(.35,.35),vertexColors:!0,roughness:.78,metalness:.06,side:l.$EB,envMapIntensity:.85});S.traverse(e=>{e instanceof l.eaF&&(e.material=U,e.castShadow=e.receiveShadow=!0)}),v.traverse(e=>{e instanceof l.eaF&&(e.castShadow=e.receiveShadow=!0,e.material instanceof l._4j&&(e.material.envMapIntensity=1.05))}),z.traverse(e=>{e instanceof l.eaF&&(e.castShadow=e.receiveShadow=!0,e.material instanceof l._4j&&(e.material.envMapIntensity=.82,t&&(e.material=new l._4j({map:e.material.map,color:e.material.color,roughness:.88,side:e.material.side}))))});let G=new Set;for(let e of(o?.traverse(e=>{let t=e instanceof l.eaF?e.material:void 0,a=t&&p[t.name];!(!t||!a||G.has(t))&&(G.add(t),(0,c.aU)(t,A[a[0]],a[1],a[2]),a[3]&&t.color.setHex(a[3]))}),Object.values(L)))y(e);for(let e of Object.values(A))y(e);for(let e of(y(C),y(M),y(v),y(x),a&&y(a),o&&y(o),_&&y(_),y(S),y(z),y(k),[...Object.values(L),...Object.values(I),v,x,a,o,_,S,z,C,M]))e?.traverse(e=>{if(e instanceof l.eaF)for(let t of[e.material].flat())t instanceof l._4j&&(0,f.c$)(t)});return r={models:L,refit:I,textures:A,court:{brazier:C,stele:M},scans:F,craft:v,arms:x,kit:a,frontier:o,village:_,legacy:S,house:z,compact:t}}function C(e,t){let a=document.createElement("canvas");return a.width=a.height=e,t(a.getContext("2d"),e),new l.GOR(a)}function M(e=!1){return C(128,(t,a)=>{let r=t.createRadialGradient(64,64,0,64,64,64);r.addColorStop(0,"white"),r.addColorStop(.22,e?"#ffffff68":"#ffffffe5"),r.addColorStop(.58,e?"#ffffff1a":"#ffffff55"),r.addColorStop(1,"#ffffff00"),t.fillStyle=r,t.fillRect(0,0,a,a)})}function F(){return C(128,(e,t)=>{e.clearRect(0,0,t,t);for(let a=0;a<9;a++){let r=a/9*Math.PI*2,o=14+a%3*8,n=64+Math.cos(r)*o*.65,l=64+Math.sin(r)*o*.65,i=e.createRadialGradient(n,l,2,n,l,38);i.addColorStop(0,"rgba(255,255,255,0.28)"),i.addColorStop(.55,"rgba(255,255,255,0.09)"),i.addColorStop(1,"rgba(255,255,255,0)"),e.fillStyle=i,e.fillRect(0,0,t,t)}})}},42968:(e,t,a)=>{a.d(t,{By:()=>d,Tx:()=>i,_P:()=>o,aU:()=>l,xX:()=>s,xq:()=>n,yP:()=>c});var r=a(96810);function o(e,t){let a="number"==typeof t?t.toFixed(2):t;return e.replace("#include <alphatest_fragment>",`
    #include <alphatest_fragment>
    float coverage = smoothstep(max(.28, ${a} - 2.5), ${a}, gl_FragCoord.w > 0.0 ? 1.0 / gl_FragCoord.w : 32.0);
    float lensPixel = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
    if (coverage < lensPixel) discard;
  `)}let n=new WeakMap;function l(e,t,a,r=1){n.set(e,{map:t,scale:a,depth:r}),e.onBeforeCompile=e=>{e.uniforms.grainMap={value:t},e.uniforms.grainScale={value:a},e.uniforms.grainDepth={value:r},e.vertexShader=e.vertexShader.replace("#include <common>","#include <common>\nvarying vec3 grainPoint;\nvarying vec3 grainAxis;").replace("#include <begin_vertex>","#include <begin_vertex>\ngrainPoint = position; grainAxis = normal;"),e.fragmentShader=`varying vec3 grainPoint;
varying vec3 grainAxis;
uniform sampler2D grainMap;
uniform float grainScale, grainDepth;
${e.fragmentShader}`.replace("#include <color_fragment>",`#include <color_fragment>
${i("grainScale","grainDepth")}`)},e.customProgramCacheKey=()=>"grain"}let i=(e,t)=>`
      vec3 gw = pow(abs(normalize(grainAxis)), vec3(4.)); gw /= max(.0001, gw.x + gw.y + gw.z);
      vec3 gp = grainPoint * ${e};
      vec3 gt = texture2D(grainMap, gp.zy).rgb * gw.x + texture2D(grainMap, gp.xz).rgb * gw.y + texture2D(grainMap, gp.xy).rgb * gw.z;
      float gl = dot(gt, vec3(.333)) / max(.02, dot(textureLod(grainMap, vec2(.5), 12.).rgb, vec3(.333)));
      diffuseColor.rgb *= mix(1., gl, ${t});`;function s(e,t,a,o,n,l,i){let s=new r._4j({color:n,roughness:.94,metalness:0,envMapIntensity:.61});return s.onBeforeCompile=r=>{r.uniforms.stoneMap={value:e},r.uniforms.stoneNormal={value:t},r.uniforms.stoneRough={value:a},r.uniforms.stoneCloud={value:o};let n="varying vec3 stonePoint; varying vec3 stoneAxis;\n";r.vertexShader=n+r.vertexShader.replace("#include <project_vertex>",`
      vec4 wp = vec4(transformed, 1.0);
      vec3 wn = objectNormal;
      #ifdef USE_INSTANCING
        wp = instanceMatrix * wp;
        wn = mat3(instanceMatrix) * wn;
      #endif
      stonePoint = (modelMatrix * wp).xyz;
      stoneAxis = normalize(mat3(modelMatrix) * wn);
      #include <project_vertex>
    `),r.fragmentShader=n+`uniform sampler2D stoneMap, stoneNormal, stoneRough, stoneCloud;
`+r.fragmentShader,r.fragmentShader=r.fragmentShader.replace("#include <map_fragment>",`
      vec3 pStone = stonePoint * ${l.toFixed(3)};
      vec3 sw = pow(abs(normalize(stoneAxis)), vec3(5.0));
      sw /= max(.0001, dot(sw, vec3(1.0)));
      vec3 weather = texture2D(stoneMap, pStone.zy).rgb * sw.x + texture2D(stoneMap, pStone.xz).rgb * sw.y + texture2D(stoneMap, pStone.xy).rgb * sw.z;
      float darkSeams = texture2D(stoneCloud, stonePoint.xz * .063 + stonePoint.y * .061).r;
      float growth = smoothstep(.43,.74,darkSeams) * (.26 + .74 * clamp(stoneAxis.y,0.,1.));
      diffuseColor.rgb *= mix(weather, weather * vec3(.63,.79,.58), growth * .62);
    `),i||(r.fragmentShader=r.fragmentShader.replace("#include <roughnessmap_fragment>",`
        #include <roughnessmap_fragment>
        float cracks = texture2D(stoneRough, pStone.zy).r * sw.x + texture2D(stoneRough, pStone.xz).r * sw.y + texture2D(stoneRough, pStone.xy).r * sw.z;
        roughnessFactor = clamp(.21+.72*cracks + .09*growth, .4, .98);
      `).replace("#include <normal_fragment_maps>",`
        vec2 nsX = texture2D(stoneNormal, pStone.zy).rg*2.0-1.0;
        vec2 nsY = texture2D(stoneNormal, pStone.xz).rg*2.0-1.0;
        vec2 nsZ = texture2D(stoneNormal, pStone.xy).rg*2.0-1.0;
        vec3 grain = vec3(0., nsX.y, nsX.x)*sw.x + vec3(nsY.x,0.,nsY.y)*sw.y + vec3(nsZ.x,nsZ.y,0.)*sw.z;
        grain -= stoneAxis * dot(grain, stoneAxis);
        normal = normalize(normal + mat3(viewMatrix) * grain * .68);
      `))},s.customProgramCacheKey=()=>`tideborn-stone-${e.uuid}-${l}-${i}`,s}function c(e,t=1.12){let a=e.getAttribute("position"),o=e.getAttribute("normal"),n=e.index;if(!a||!o||e.userData.softened)return;e.userData.softened=!0;let l=(n?n.count:a.count)/3|0,i=e=>n?n.getX(e):e;e.boundingBox??e.computeBoundingBox();let s=e.boundingBox.getSize(new r.Pq0),d=16384/Math.max(s.x,s.y,s.z,1e-6),f=1;for(;f<2*a.count;)f*=2;let m=new Int32Array(f),u=new Int32Array(3*a.count),h=new Uint32Array(a.count),g=0;for(let e=0;e<a.count;e++){let t=Math.round(a.getX(e)*d),r=Math.round(a.getY(e)*d),o=Math.round(a.getZ(e)*d),n=(Math.imul(t,0x466f45d)^Math.imul(r,0x127409f)^Math.imul(o,0x4f9ffb7))&f-1;for(let a=m[n];;a=m[n]){if(!a){u[3*g]=t,u[3*g+1]=r,u[3*g+2]=o,m[n]=++g,h[e]=g-1;break}if(u[3*a-3]===t&&u[3*a-2]===r&&u[3*a-1]===o){h[e]=a-1;break}n=n+1&f-1}}let p=new Float32Array(3*l),_=new Uint32Array(g+1);for(let e=0;e<l;e++){let t=i(3*e),r=i(3*e+1),o=i(3*e+2),n=a.getX(r)-a.getX(t),l=a.getY(r)-a.getY(t),s=a.getZ(r)-a.getZ(t),c=a.getX(o)-a.getX(t),d=a.getY(o)-a.getY(t),f=a.getZ(o)-a.getZ(t),m=l*f-s*d,u=s*c-n*f,g=n*d-l*c,v=Math.sqrt(m*m+u*u+g*g)||1;p[3*e]=m/v,p[3*e+1]=u/v,p[3*e+2]=g/v,_[h[t]+1]++,_[h[r]+1]++,_[h[o]+1]++}for(let e=1;e<_.length;e++)_[e]+=_[e-1];let v=new Uint32Array(3*l),x=_.slice();for(let e=0;e<l;e++)for(let t=0;t<3;t++)v[x[h[i(3*e+t)]]++]=e;let w=new Float32Array(3*a.count),b=Math.cos(t);for(let e=0;e<a.count;e++){let t=o.getX(e),a=o.getY(e),r=o.getZ(e),n=0,l=0,i=0;for(let o=_[h[e]];o<_[h[e]+1];o++){let e=3*v[o],s=p[e]*t+p[e+1]*a+p[e+2]*r;if(Math.abs(s)>b){let t=s<0?-1:1;n+=p[e]*t,l+=p[e+1]*t,i+=p[e+2]*t}}let s=Math.sqrt(n*n+l*l+i*i);w[3*e]=s>1e-12?n/s:t,w[3*e+1]=s>1e-12?l/s:a,w[3*e+2]=s>1e-12?i/s:r}e.setAttribute("normal",new r.THS(w,3))}function d(e,t,a,r){let o=e.onBeforeCompile,n=e.customProgramCacheKey(),{scale:l,depth:i,relief:s,coat:c}=r,d=c?"yz":"zy";return e.onBeforeCompile=(r,n)=>{for(let t of(o.call(e,r,n),["begin_vertex","project_vertex"]))if(!r.vertexShader.includes(`#include <${t}>`))throw Error("peltGrain: no "+t);for(let e of["color_fragment","roughnessmap_fragment","normal_fragment_maps","lights_fragment_end"])if(!r.fragmentShader.includes(`#include <${e}>`))throw Error("peltGrain: no "+e);r.uniforms.peltMap={value:t},r.uniforms.peltNormal={value:a};let f="varying vec3 peltPoint; varying vec3 peltAxis; varying float peltFar;\n";r.vertexShader=f+r.vertexShader.replace("#include <begin_vertex>","#include <begin_vertex>\npeltPoint = position; peltAxis = normal;").replace("#include <project_vertex>","#include <project_vertex>\npeltFar = -mvPosition.z;"),r.fragmentShader=`${f}uniform sampler2D peltMap, peltNormal;
vec3 peltW; float peltL = 1.; float peltOn = 0.;
${r.fragmentShader}`.replace("#include <color_fragment>",`#include <color_fragment>
        peltOn = 1. - smoothstep(6., 14., peltFar);
        peltW = pow(abs(normalize(peltAxis)), vec3(5.)); peltW /= max(.0001, peltW.x + peltW.y + peltW.z);
        if (peltOn > .01) {
          vec3 pp = peltPoint * ${l.toFixed(3)};
          vec3 pt = texture2D(peltMap, pp.${d}).rgb * peltW.x + texture2D(peltMap, pp.xz).rgb * peltW.y + texture2D(peltMap, pp.xy).rgb * peltW.z;
          peltL = dot(pt, vec3(.333)) / max(.02, dot(textureLod(peltMap, vec2(.5), 12.).rgb, vec3(.333)));
          diffuseColor.rgb *= mix(1., clamp(peltL, .3, 1.9), ${i.toFixed(2)} * peltOn);
        }`).replace("#include <roughnessmap_fragment>","#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + (1. - peltL) * .22 * peltOn, .08, 1.);").replace("#include <normal_fragment_maps>",`#include <normal_fragment_maps>
        if (peltOn > .01) {
          vec3 pq = peltPoint * ${l.toFixed(3)};
          vec2 fx = texture2D(peltNormal, pq.${d}).xy * 2. - 1., fy = texture2D(peltNormal, pq.xz).xy * 2. - 1., fz = texture2D(peltNormal, pq.xy).xy * 2. - 1.;
          vec3 fg = ${c?"vec3(0., fx.x, fx.y)":"vec3(0., fx.y, fx.x)"} * peltW.x + vec3(fy.x, 0., fy.y) * peltW.y + vec3(fz.x, fz.y, 0.) * peltW.z;
          // tangent directions from the screen: right for a posed body, whose rest-space axes no longer match the view
          vec3 dp1 = dFdx(-vViewPosition), dp2 = dFdy(-vViewPosition), dr1 = dFdx(peltPoint), dr2 = dFdy(peltPoint);
          vec3 vb = dp1 * (dot(fg, dr1) / max(dot(dr1, dr1), 1e-9)) + dp2 * (dot(fg, dr2) / max(dot(dr2, dr2), 1e-9));
          float vl = length(vb); if (vl > 1e-6) { vb *= min(1., length(fg) / vl); normal = normalize(normal + (vb - normal * dot(vb, normal)) * ${s.toFixed(2)} * peltOn); }
        }`),c&&(r.fragmentShader=r.fragmentShader.replace("#include <lights_fragment_end>",`#include <lights_fragment_end>
        float fuzz = pow(1. - saturate(dot(nonPerturbedNormal, normalize(vViewPosition))), 3.) * clamp(peltL, .5, 1.6);
        reflectedLight.indirectDiffuse += diffuseColor.rgb * fuzz * .55;
        #if NUM_DIR_LIGHTS > 0
          reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * fuzz * .3 * saturate(dot(normal, directionalLights[0].direction) + .5);
        #endif`))},e.customProgramCacheKey=()=>`${n}-pelt-${l}-${i}-${s}-${c}`,e}},60438:(e,t,a)=>{a.d(t,{$p:()=>m,F9:()=>g,N2:()=>u,T0:()=>h,ZW:()=>p,a:()=>d,bZ:()=>i,tu:()=>s});var r=a(75959),o=a(96810),n=a(31142),l=a(46338);let i=["rock_face_01","rock_face_02","namaqualand_boulder_02","rock_moss_set_01","dead_tree_trunk","dead_tree_trunk_02","tree_stump_01","root_cluster_01"],s=()=>Object.fromEntries(i.map(e=>[e,[]])),c=e=>!e.includes("rock")&&!e.includes("boulder");function d(e,t,a){let n=()=>{let n=new Uint32Array(e.index.array),[l]=r.x.simplify(n,e.getAttribute("position").array,e.getAttribute("position").itemSize,3*Math.floor(n.length*t/3),.05,a);e.setIndex(new o.THS(l,1))};f?n():r.x.ready.then(n)}let f=!1;function m(e,t=.28){let a=e.onBeforeCompile,r=e.customProgramCacheKey();return e.onBeforeCompile=(r,o)=>{a.call(e,r,o);let n="#include <roughnessmap_fragment>";if(!r.fragmentShader.includes(n)||!r.vertexShader.includes("#include <project_vertex>"))return console.error("stone shader chunk missing");let l="varying vec3 rockAt; varying float rockUp; varying float rockFoot;\n";r.vertexShader=l+r.vertexShader.replace("#include <project_vertex>",`#include <project_vertex>
      vec4 rockP = vec4(transformed, 1.0); vec3 rockN = objectNormal;
      #ifdef USE_INSTANCING
        rockP = instanceMatrix * rockP; rockN = mat3(instanceMatrix) * rockN;
      #endif
      rockAt = (modelMatrix * rockP).xyz; rockUp = normalize(mat3(modelMatrix) * rockN).y; rockFoot = transformed.y;`),r.fragmentShader=l+`float rockNoise(vec3 p) {
        vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        float n = dot(i, vec3(1.0, 57.0, 113.0));
        vec4 a = fract(sin(vec4(n, n + 1.0, n + 57.0, n + 58.0)) * 43758.5453), b = fract(sin(vec4(n + 113.0, n + 114.0, n + 170.0, n + 171.0)) * 43758.5453);
        vec4 c = mix(a, b, f.z); vec2 d = mix(c.xz, c.yw, f.x); return mix(d.x, d.y, f.y);
      }
`+r.fragmentShader.replace(n,`
      float r1 = rockNoise(rockAt * 0.85), r2 = rockNoise(rockAt * 3.1), r3 = rockNoise(rockAt * 13.0);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722))) * vec3(0.93, 0.97, 1.0), 0.6);
      #ifdef USE_MAP
        // the same scan six times smaller: pits and grain the big picture cannot hold
        float fine = dot(texture2D(map, vMapUv * 6.0).rgb, vec3(0.333)) / max(0.02, dot(textureLod(map, vec2(0.5), 12.0).rgb, vec3(0.333)));
        diffuseColor.rgb *= clamp(mix(1.0, fine, 0.6), 0.5, 1.6);
      #endif
      diffuseColor.rgb *= (0.72 + 0.56 * r1) * (0.84 + 0.32 * r3);
      float wetFoot = max(1.0 - smoothstep(${(t+.02).toFixed(2)}, ${(t+.34).toFixed(2)}, rockFoot + (r2 - 0.5) * 0.3), 1.0 - smoothstep(0.1, 1.15, rockAt.y + (r1 - 0.5) * 0.7));
      float moss = smoothstep(0.55, 0.76, rockUp * 0.72 + (r1 - 0.5) * 0.8 + (r2 - 0.5) * 0.45 + 0.05) * smoothstep(0.8, 1.7, rockAt.y) * (1.0 - wetFoot * 0.7);
      diffuseColor.rgb *= mix(vec3(1.0), vec3(0.40, 0.39, 0.34), wetFoot);
      diffuseColor.rgb = mix(diffuseColor.rgb, mix(vec3(0.022, 0.040, 0.008), vec3(0.135, 0.175, 0.030), r3 * 0.6 + r2 * 0.4), moss * 0.94);
      ${n}
      roughnessFactor = mix(mix(roughnessFactor, 0.26, wetFoot * 0.85), 0.96, moss);`)},e.customProgramCacheKey=()=>`shore-stone-1|${t}|${r}`,e}function u(e,t){let a;e.updateMatrixWorld(!0);let r=[];e.traverse(e=>{if(!(e instanceof o.eaF))return;a=e.material;let t=new o.LoY;for(let a of["position","normal","uv"]){let r=e.geometry.getAttribute(a),n=new Float32Array(r.count*r.itemSize);for(let e=0;e<r.count;e++)for(let t=0;t<r.itemSize;t++)n[e*r.itemSize+t]=r.getComponent(e,t);t.setAttribute(a,new o.THS(n,r.itemSize))}t.setIndex(e.geometry.index.clone()),t.applyMatrix4(e.matrixWorld),r.push(t)});let i=(0,n.pP)(r);i.computeBoundingBox();let{min:s,max:f}=i.boundingBox;i.translate(-(s.x+f.x)/2,-s.y,-(s.z+f.z)/2);let u=(f.x-s.x)/2,h=(f.z-s.z)/2;h>u&&(i.rotateY(Math.PI/2),[u,h]=[h,u]);let g=1/u;if(c(t))i.scale(g,g,g).translate(0,-.05,0);else{let e=(0,l.clamp)(h/u,.72,1)/h,t=Math.sqrt(g*e),a=(f.y-s.y)*t;i.scale(g,t,e).translate(0,.28-.18*a,0)}return t.startsWith("rock_face")&&function(e){let t=e.getAttribute("position"),a=t.count,r=e.index.array,o=e.clone(),i=o.getAttribute("position"),s=Array.from({length:22},()=>9),c=e=>(0,l.clamp)((t.getX(e)+1)*10,0,20),d=0,f=0,m=0,u=0;for(let e=0;e<a;e++){for(let a of[Math.floor(c(e)),Math.ceil(c(e))])s[a]=Math.min(s[a],t.getZ(e));d+=t.getY(e)/a,f+=t.getZ(e)/a}for(let e=0;e<a;e++)m+=(t.getY(e)-d)**2,u+=(t.getY(e)-d)*(t.getZ(e)-f);for(let e=0;e<a;e++){let a=Math.floor(c(e)),r=s[a]+(s[a+1]-s[a])*(c(e)-a);i.setZ(e,r+Math.max(0,.03-.25*(t.getZ(e)-f-u/m*(t.getY(e)-d))))}o.setIndex([...r].reverse()).computeVertexNormals();let h=new Map,g=Array.from({length:a},(e,a)=>{let r=`${t.getX(a)},${t.getY(a)},${t.getZ(a)}`;return h.get(r)??(h.set(r,a),a)}),p=[...r,...Array.from(o.index.array,e=>e+a)],_=new Set,v=e=>r[e-e%3+(e+1)%3];for(let e=0;e<r.length;e++)_.add(g[r[e]]*a+g[v(e)]);for(let e=0;e<r.length;e++){let t=r[e],o=v(e);_.has(g[o]*a+g[t])||p.push(o,t,t+a,o,t+a,o+a)}let x=(0,n.pP)([e,o]);e.copy(x).setIndex(p)}(i),"root_cluster_01"===t&&a.color.setRGB(.6,.68,.62),c(t)||m(a),i.computeBoundingSphere(),i.userData.sharedAsset=!0,d(i,"rock_moss_set_01"===t?.25:c(t)?.5:t.startsWith("rock_face")?.15:.24),a.side=o.$EB,{geometry:i,material:a}}function h(e,t){let a=Math.abs(Math.floor(7.31*e.x+3.17*e.z))%10;return a<(t?6:4)?"namaqualand_boulder_02":a<7?"rock_face_02":"rock_face_01"}r.x.ready.then(()=>f=!0);let g=(e,t,a)=>[-.55,0,.55].map(r=>({x:e.x+Math.cos(a)*t*r,z:e.z-Math.sin(a)*t*r}));function p(e,t,{bare:a,free:r,mark:o}){let n=(0,l.rand)(9127+131*e.id),i=e.id<8,s=i?1:.2,c=6===e.id,d=(t,r,o)=>{for(let c=0,d=0;c<t*s&&d<r*s;c++){let t={x:e.x+(2*n()-1)*e.rx*1.08,z:e.z+(2*n()-1)*e.rz*1.08};!(i&&30>(0,l.dist)(t,(0,l.temple)(e.id)))&&o(t,a(t,e))&&d++}},f=(e,a,r,o,l,i=.9+.3*n())=>t[e].push({x:a.x,z:a.z,y:r,scale:o,yaw:l,light:i}),m=0;d(5e3,44,(t,l)=>{if(l<1.2)return!1;let i=a({x:t.x+2,z:t.z},e)-a({x:t.x-2,z:t.z},e),s=a({x:t.x,z:t.z+2},e)-a({x:t.x,z:t.z-2},e),c=Math.hypot(i,s),d=2.5+1.6*n();if(c<2.2||!r(t,d,12))return!1;let u={x:-i/c,z:-s/c};if(f(.5>n()?"rock_face_01":"rock_face_02",t,l-.3*d-Math.min(1.4,.3*c),d,Math.atan2(u.x,u.z)),o(t,.72*d,d,void 0,!0),m++%2==0){let r={x:t.x+u.x*d*1.15,z:t.z+u.z*d*1.15};f("rock_moss_set_01",r,a(r,e)-.4,.6*d,6.28*n())}return!0});let u=(e,t,a)=>{for(let r of g(e,t,a))o(r,.22*t,.25*t)};d(2400,24,(e,t)=>{if(t<.45||t>2.1||!r(e,2,6))return!1;let a=1.4+1.1*n(),o=6.28*n();return f("dead_tree_trunk",e,t-.06,a,o,4.5),u(e,a,o),!0});let h=(t,a,o,i,s)=>d(1500,a,(a,d)=>{let m=o+n()*i;if(d<2.6||c&&d>45||4>(0,l.road)(e,a.x-e.x,a.z-e.z)||!r(a,m,4))return!1;let u=6.28*n();return f(t,a,d-.08,m,u),s?.(a,m,u),!0});h("dead_tree_trunk_02",26,1.5,1,u),h("tree_stump_01",30,.7,.6,(e,t)=>o(e,.5*t,.6*t)),c||h("root_cluster_01",30,.9,.9)}},90657:(e,t,a)=>{let r;a.d(t,{I:()=>n,Y:()=>i});var o=a(96810);let n={value:0},l="function"==typeof matchMedia&&matchMedia("(max-width:720px), (pointer:coarse)").matches;function i(e,t,a,s=1,c){let d=(r??=new o.bdM(1,1).translate(0,.5,0)).clone();d.boundingSphere=new o.iyt(e.clone().setY(e.y+.75*a),Math.max(1.6*t,a));let f=void 0===c?void 0:new o.Q1f(c),m=void 0!==f&&f.r>f.b;f&&m&&f.setRGB(f.r,.7*f.g,.2*f.b);let u=m?new o.Q1f(1,.56,.07):new o.Q1f(.42,.95,1),h=(e,t,a)=>f?f.clone().lerp(u,t).multiplyScalar(a):new o.Q1f(...e),g=new o.BKk({name:"Flame",defines:l?{LITE:""}:{},transparent:!0,depthWrite:!1,side:o.$EB,blending:o.bCz,blendSrc:o.qad,blendDst:o.OuU,uniforms:{time:n,base:{value:e},size:{value:new o.I9Y(t,a)},heat:{value:s},deep:{value:h([.78,.05,.002],0,.4)},body:{value:h([1.5,.17,.006],0,1.2)},hot:{value:h([3,.82,.035],.35,1.8)},core:{value:h([4.4,2.6,.75],.85,2.6)},coreAt:{value:f?.72:.62},rootSkin:{value:f?h([0,0,0],0,.9):new o.Q1f(.02,.62,1.5)},rootHeart:{value:f?h([0,0,0],.8,2):new o.Q1f(2.6,2.3,1.7)},redOff:{value:.65*!f}},vertexShader:`
      uniform vec3 base; uniform vec2 size; varying vec2 vP; varying float seed;
      void main() {
        mat4 m = modelMatrix;
        #ifdef USE_INSTANCING
          m = modelMatrix * instanceMatrix;
        #endif
        vec3 o = (m * vec4(base, 1.0)).xyz, to = cameraPosition - o;
        float s = length(m[1].xyz);
        seed = fract(dot(o.xz, vec2(0.137, 0.311))) * 37.0;
        // a card that moves with a foe must not churn: instances are told apart by number, not by place
        #ifdef USE_INSTANCING
          seed = float(gl_InstanceID) * 7.31;
        #endif
        to = normalize(vec3(to.x, 0.0, to.z) + vec3(1e-4, 0.0, 0.0));
        // the card is wider and taller than the flame: loose licks and sparks live around it
        vP = vec2(position.x * 3.0, position.y * 1.75 - 0.1);
        vec3 p = o + vec3(to.z, 0.0, -to.x) * vP.x * 0.5 * size.x * s + vec3(0.0, vP.y * size.y * s, 0.0) + to * 0.2 * size.x * s;
        gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
      }`,fragmentShader:`
      uniform float time, heat, coreAt, redOff; uniform vec3 deep, body, hot, core, rootSkin, rootHeart; varying vec2 vP; varying float seed;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + 1.0), f.x), f.y); }
      #ifdef LITE
      float fbm(vec2 p) { return noise(p) * 0.7 + 0.15; }
      #else
      float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.03 + 7.1) * 0.29 + noise(p * 4.1 + 3.7) * 0.16; }
      #endif
      // 1 on the tongue's spine, 0 at its skin
      float tongue(vec2 p, float cx, float w, float h) {
        float u = max(p.y, 0.0) / h, side = w * pow(max(0.0, 1.0 - u), 0.7) * (0.62 + 0.38 * smoothstep(0.0, 0.25, u)) + 0.025;
        return 1.0 - abs(p.x - cx * (0.4 + u)) / side - smoothstep(0.7, 1.05, u) - max(0.0, u - 1.0) * 5.0;
      }
      void main() {
        float t = time * 1.1 + seed, x = vP.x, y = vP.y, up = max(y, 0.0);
        x += (sin(t * 1.9 + y * 2.4) * 0.09 + sin(t * 3.9 + y * 5.3) * 0.045) * up;
        float slow = fbm(vec2(x * 1.7 + seed, y * 2.1 - t * 2.1)), fast = fbm(vec2(x * 4.0 - seed, y * 3.6 - t * 3.9));
        vec2 p = vec2(x + (slow - 0.5) * 1.1 * up + (fast - 0.5) * 0.45 * up, y + (fast - 0.5) * 0.14 * up);
        float f = tongue(p, 0.0, 0.80, 1.02 + 0.10 * sin(t * 5.1));
        f = max(f, tongue(p, -0.36 + 0.09 * sin(t * 2.3), 0.40, 0.64 + 0.17 * sin(t * 3.3 + 1.0)));
        f = max(f, tongue(p, 0.34 + 0.09 * sin(t * 2.9 + 2.0), 0.38, 0.72 + 0.19 * sin(t * 4.1)));
        f += (fast - 0.5) * 1.35 * smoothstep(0.08, 0.75, y) + (slow - 0.5) * 0.45 * up;
        // noise must not light the thin spine above the tip: only the loose licks live up there
        f -= smoothstep(1.0, 1.3, y) * 2.0;
        float foot = smoothstep(-0.07, 0.11, y), a = smoothstep(0.0, 0.22, f) * foot;
        float lick = smoothstep(0.71, 0.77, noise(vec2(x * 5.2 + seed * 2.0, y * 3.8 - t * 3.8))) * smoothstep(0.6, 0.85, y) * (1.0 - smoothstep(0.95, 1.25, y)) * (1.0 - smoothstep(0.2, 0.75, abs(x)));
        a = max(a, lick * 0.85);
        float warm = clamp(max(f * 0.92 - y * 0.40 + (fast - 0.5) * 0.6 + (noise(vec2(x * 8.0 + slow * 3.0, y * 4.5 - t * 6.0)) - 0.5) * 0.34, lick * 0.45), 0.0, 1.2);
        vec3 c = mix(deep, body, smoothstep(0.02, 0.24, warm));
        c = mix(c, hot, smoothstep(0.26, 0.58, warm));
        c = mix(c, core, smoothstep(coreAt, coreAt + 0.33, warm));
        // the root burns clean: blue at the skin, pale within
        float root = smoothstep(0.18, 0.02, y + (fast - 0.5) * 0.12), inner = smoothstep(0.6, 0.95, f);
        c = mix(c, mix(rootSkin, rootHeart, inner), root * 0.8);
        // half-blended orange and blue turns magenta, so the red leaves first
        c.r *= 1.0 - redOff * smoothstep(0.0, 0.5, root) * (1.0 - inner);
        vec2 g = vec2(x * 4.2 + sin(y * 3.1 + t) * 0.55, y * 5.0 - t * 4.4), cell = floor(g);
        vec2 d = fract(g) - 0.5 - (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.6;
        float px = length(fwidth(g));
        float spark = step(0.88, hash(cell + floor(seed))) * (1.0 - smoothstep(0.035, 0.085 + px * 0.7, length(d * vec2(1.0, 0.5)))) * min(1.0, 0.25 / max(px, 1e-3));
        spark *= smoothstep(0.55, 0.9, y) * (1.0 - smoothstep(1.2, 1.6, y)) * (1.0 - smoothstep(0.4, 1.1, abs(x)));
        float halo = exp(-(vP.x * vP.x * 2.2 + (y - 0.35) * (y - 0.35) * 6.0)) * 0.11 * foot;
        float flick = 0.86 + 0.28 * noise(vec2(t * 6.0, seed));
        vec3 light = c * a + body * halo + hot * spark * 1.7;
        gl_FragColor = vec4(light * heat * flick, a * mix(0.93, 0.62, smoothstep(0.55, 1.0, warm)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`}),p=new o.eaF(d,g);return p.name="CourtFlame",p.renderOrder=6,p}}}]);