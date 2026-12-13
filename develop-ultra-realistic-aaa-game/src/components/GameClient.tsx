"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ChronicleRecordRow } from "@/db/schema";
import { GameEngine } from "@/game/engine";
import { DEFAULT_SETTINGS, type GameSettings, type HeroId, type HudSnapshot } from "@/game/types";
import type { FullSave, SaveSummary } from "@/lib/save-types";
import { Hud } from "./Hud";
import { InventoryModal } from "./InventoryModal";
import { DialogueOverlay, OutcomeOverlay, PauseModal } from "./PauseModal";
import { QuestCodexModal } from "./QuestCodexModal";
import { TitleScreen } from "./TitleScreen";
import { WorldMapModal } from "./WorldMapModal";

type ActiveModal = null | "inventory" | "storage" | "craft" | "map" | "quests" | "pause" | "title_settings";

const SETTINGS_KEY = "araya_tideborn_settings_v1";

export function GameClient() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [modal, setModal] = useState<ActiveModal>(null);
  const [settings, setSettings] = useState<GameSettings>(DEFAULT_SETTINGS);
  const [saves, setSaves] = useState<SaveSummary[]>([]);
  const [chronicle, setChronicle] = useState<ChronicleRecordRow[]>([]);
  const [activeSaveId, setActiveSaveId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);

  const refreshLists = useCallback(async () => {
    try {
      const [sRes, cRes] = await Promise.all([fetch("/api/saves"), fetch("/api/chronicle")]);
      if (sRes.ok) {
        const sd = await sRes.json();
        setSaves(sd.saves ?? []);
      }
      if (cRes.ok) {
        const cd = await cRes.json();
        setChronicle(cd.records ?? []);
      }
    } catch {
      // Ignore transient network errors
    }
  }, []);

  // Load saved settings
  useEffect(() => {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      if (raw) {
        const parsed = { ...DEFAULT_SETTINGS, ...JSON.parse(raw) } as GameSettings;
        setSettings(parsed);
      }
    } catch {
      // ignore
    }
    refreshLists();
  }, [refreshLists]);

  // Mount Three.js engine once
  useEffect(() => {
    if (!mountRef.current || engineRef.current) return;
    const eng = new GameEngine(
      mountRef.current,
      (snap) => setHud(snap),
      (m) => {
        if (m === "storage") setModal("storage");
        else if (m === "craft") setModal("craft");
        else if (m === "inventory") setModal("inventory");
        else setModal(null);
      }
    );
    engineRef.current = eng;
    return () => {
      eng.dispose();
      engineRef.current = null;
    };
  }, []);

  // Sync persisted settings into engine once mounted
  useEffect(() => {
    engineRef.current?.applySettings(settings);
  }, [settings]);

  // Sync modal block state into engine
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    eng.setUiBlocked(modal !== null);
    if (modal === "pause" && hud?.mode === "playing") eng.setMode("paused");
    else if (modal === null && hud?.mode === "paused") eng.setMode("playing");
  }, [modal, hud?.mode]);

  const handleSave = useCallback(async () => {
    const eng = engineRef.current;
    if (!eng || saving) return;
    setSaving(true);
    try {
      let saveId = activeSaveId;
      if (!saveId) {
        const c = await fetch("/api/saves", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            slotNumber: 1,
            heroId: hud?.heroId ?? "amana",
            heroName: hud?.heroName ?? "Amana",
          }),
        });
        if (c.ok) {
          const cd = await c.json();
          saveId = cd.save?.id ?? null;
          setActiveSaveId(saveId);
        }
      }
      if (saveId) {
        const payload = eng.exportSave();
        const res = await fetch(`/api/saves/${saveId}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (res.ok) {
          eng.markSaved();
          refreshLists();
        }
      }
    } finally {
      setSaving(false);
    }
  }, [activeSaveId, hud?.heroId, hud?.heroName, refreshLists, saving]);

  // Global modal hotkeys
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (!hud || hud.loading || hud.mode === "title") return;
      if (e.code === "KeyI") setModal((m) => (m === "inventory" || m === "storage" || m === "craft" ? null : "inventory"));
      else if (e.code === "KeyM") setModal((m) => (m === "map" ? null : "map"));
      else if (e.code === "KeyJ") setModal((m) => (m === "quests" ? null : "quests"));
      else if (e.code === "Escape" || e.code === "KeyP") {
        setModal((m) => (m ? null : "pause"));
      } else if (e.code === "F5") {
        e.preventDefault();
        handleSave();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [hud, handleSave]);

  const handleChangeSettings = (next: GameSettings) => {
    setSettings(next);
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleNewGame = async (slot: number, heroId: HeroId, heroName: string) => {
    const eng = engineRef.current;
    if (!eng) return;
    setBusy(true);
    try {
      const res = await fetch("/api/saves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ slotNumber: slot, heroId, heroName }),
      });
      if (res.ok) {
        const data = await res.json();
        const save = data.save as FullSave;
        setActiveSaveId(save.id);
        eng.loadSave(save);
        refreshLists();
      } else {
        // Offline fallback — still launches smoothly
        eng.startNewGame(heroId, heroName);
      }
    } catch {
      eng.startNewGame(heroId, heroName);
    } finally {
      setBusy(false);
    }
  };

  const handleLoadSave = async (id: number) => {
    const eng = engineRef.current;
    if (!eng) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/saves/${id}`);
      if (res.ok) {
        const data = await res.json();
        setActiveSaveId(id);
        eng.loadSave(data.save as FullSave);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSave = async (id: number) => {
    await fetch(`/api/saves/${id}`, { method: "DELETE" });
    if (activeSaveId === id) setActiveSaveId(null);
    refreshLists();
  };

  const handleRecordHall = async () => {
    if (!hud) return;
    await fetch("/api/chronicle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        heroName: hud.heroName,
        heroId: hud.heroId,
        title: hud.victory ? "Liberator of the Sovereign Isles" : `Guardian of ${hud.regionName}`,
        level: hud.level,
        islandsFreed: hud.liberatedIslands.length,
        bossesSlain: hud.stats.bossesSlain,
        enemiesDefeated: hud.stats.enemiesDefeated,
        guanin: hud.guanin,
        playSeconds: Math.round(hud.stats.playSeconds),
        victory: hud.victory,
      }),
    });
    refreshLists();
    engineRef.current?.markSaved();
  };

  const isTitle = !hud || hud.loading || hud.mode === "title";

  return (
    <div className="relative w-screen h-screen overflow-hidden bg-[#070b10]">
      {/* Full-viewport live WebGL2 canvas */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Title & loading overlay */}
      {isTitle && (
        <TitleScreen
          loading={!hud || hud.loading}
          loadProgress={hud?.loadProgress ?? 0.04}
          loadLabel={hud?.loadLabel ?? "Initializing 3D engine…"}
          saves={saves}
          chronicle={chronicle}
          busy={busy}
          onNewGame={handleNewGame}
          onLoadSave={handleLoadSave}
          onDeleteSave={handleDeleteSave}
          onOpenSettings={() => setModal("title_settings")}
        />
      )}

      {/* Active gameplay HUD */}
      {hud && !hud.loading && hud.mode === "playing" && !modal && (
        <Hud
          hud={hud}
          showFps={settings.showFps}
          soundOn={settings.sound}
          saving={saving}
          onToggleSound={() => handleChangeSettings({ ...settings, sound: !settings.sound })}
          onOpenMap={() => setModal("map")}
          onOpenInventory={() => setModal("inventory")}
          onOpenQuests={() => setModal("quests")}
          onOpenPause={() => setModal("pause")}
          onSave={handleSave}
          onEquip={(id) => engineRef.current?.equipWeapon(id)}
          onTouchAction={(a) => engineRef.current?.triggerTouchAction(a)}
          onTouchMove={(x, y) => engineRef.current?.setTouchMove(x, y)}
        />
      )}

      {/* NPC Dialogue */}
      {hud?.dialogue && !modal && (
        <DialogueOverlay
          dialogue={hud.dialogue}
          onChoose={(c) => engineRef.current?.handleDialogueChoice(c)}
        />
      )}

      {/* Inventory / Barbacoa Storage / Crafting / Arsenal */}
      {hud && (modal === "inventory" || modal === "storage" || modal === "craft") && (
        <InventoryModal
          hud={hud}
          initialTab={modal === "storage" ? "storage" : modal === "craft" ? "craft" : "pack"}
          onClose={() => setModal(null)}
          onUse={(id) => engineRef.current?.useItem(id)}
          onMove={(id, from, qty) => engineRef.current?.moveItem(id, from, qty)}
          onDrop={(id, qty) => engineRef.current?.dropItem(id, qty)}
          onCraft={(id) => engineRef.current?.craftRecipe(id)}
          onEquip={(id) => engineRef.current?.equipWeapon(id)}
        />
      )}

      {/* World Atlas */}
      {hud && modal === "map" && (
        <WorldMapModal
          hud={hud}
          onClose={() => setModal(null)}
          onFastTravel={(id) => engineRef.current?.fastTravel(id)}
          onSetWaypoint={(x, z, label) => engineRef.current?.setWaypoint(x, z, label)}
          onClearWaypoint={() => engineRef.current?.clearWaypoint()}
        />
      )}

      {/* Quests & Codex */}
      {hud && modal === "quests" && (
        <QuestCodexModal
          hud={hud}
          onClose={() => setModal(null)}
          onTrack={(id) => engineRef.current?.setActiveQuest(id)}
        />
      )}

      {/* Pause / Settings */}
      {hud && (modal === "pause" || modal === "title_settings") && (
        <PauseModal
          hud={hud}
          settings={settings}
          fromTitle={modal === "title_settings"}
          saving={saving}
          onChangeSettings={handleChangeSettings}
          onSetTime={(h) => engineRef.current?.setTimeOfDay(h)}
          onSetWeather={(w) => engineRef.current?.setWeather(w)}
          onSave={handleSave}
          onRecordHall={handleRecordHall}
          onResume={() => setModal(null)}
          onReturnTitle={() => {
            setModal(null);
            engineRef.current?.setMode("title");
          }}
        />
      )}

      {/* Victory / Defeat */}
      {hud && (hud.mode === "victory" || hud.mode === "defeat") && (
        <OutcomeOverlay
          kind={hud.mode}
          hud={hud}
          onContinue={() => engineRef.current?.setMode("playing")}
          onRespawn={() => engineRef.current?.respawn()}
          onRecordHall={handleRecordHall}
          onTitle={() => engineRef.current?.setMode("title")}
        />
      )}
    </div>
  );
}
