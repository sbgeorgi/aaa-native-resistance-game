"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { SovereignEngine } from "@/game/engine";
import {
  DEFAULT_SETTINGS,
  type ContainerType,
  type GameSettings,
  type HudNotification,
  type HudSnapshot,
  type InventoryEntry,
  type NpcDef,
  type QuestState,
  type SaveSnapshot,
  type WeaponId,
} from "@/game/types";
import { GameHud } from "./GameHud";
import { InventoryModal } from "./InventoryModal";
import { NpcDialogue } from "./NpcDialogue";
import { PauseMenu } from "./PauseMenu";
import { QuestsCodexModal } from "./QuestsCodexModal";
import { TitleScreen, type ChronicleItem, type SaveSummary } from "./TitleScreen";
import { WorldAtlas } from "./WorldAtlas";

type Overlay = "none" | "map" | "inventory" | "quests" | "pause" | "npc";

export function GameShell() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<SovereignEngine | null>(null);

  const [screen, setScreen] = useState<"title" | "playing">("title");
  const [loading, setLoading] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [loadLabel, setLoadLabel] = useState("Preparing voyage…");
  const [saves, setSaves] = useState<SaveSummary[]>([]);
  const [chronicle, setChronicle] = useState<ChronicleItem[]>([]);

  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [notifications, setNotifications] = useState<HudNotification[]>([]);
  const [overlay, setOverlay] = useState<Overlay>("none");
  const [invTab, setInvTab] = useState<"backpack" | "vault" | "ship_hold" | "craft">("backpack");
  const [activeNpc, setActiveNpc] = useState<NpcDef | null>(null);

  const [uiState, setUiState] = useState<{
    inventory: InventoryEntry[];
    quests: QuestState[];
    gold: number;
    pearls: number;
    unlockedWeapons: WeaponId[];
    discoveredCodex: string[];
    liberatedIslands: string[];
    awakenedShrines: string[];
    defeatedBosses: string[];
    blessedSpirits: string[];
    stats: SaveSnapshot["worldState"]["stats"];
    settings: GameSettings;
  }>({
    inventory: [],
    quests: [],
    gold: 0,
    pearls: 0,
    unlockedWeapons: ["tidecall_staff"],
    discoveredCodex: [],
    liberatedIslands: ["yara"],
    awakenedShrines: [],
    defeatedBosses: [],
    blessedSpirits: [],
    stats: {
      enemiesDefeated: 0,
      bossesDefeated: 0,
      shipsCaptured: 0,
      itemsGathered: 0,
      distanceTraveled: 0,
      shrinesAwakened: 0,
      questsCompleted: 0,
    },
    settings: { ...DEFAULT_SETTINGS },
  });

  const fetchTitleData = useCallback(async () => {
    try {
      const [sRes, cRes] = await Promise.all([
        fetch("/api/saves", { cache: "no-store" }),
        fetch("/api/chronicle", { cache: "no-store" }),
      ]);
      if (sRes.ok) {
        const sd = await sRes.json();
        setSaves(sd.saves ?? []);
      }
      if (cRes.ok) {
        const cd = await cRes.json();
        setChronicle(cd.events ?? []);
      }
    } catch {
      // ignore network error on title load
    }
  }, []);

  useEffect(() => {
    fetchTitleData();
  }, [fetchTitleData]);

  // Keep engine input lock synced with active overlay
  useEffect(() => {
    const eng = engineRef.current;
    if (!eng) return;
    if (overlay === "pause") {
      eng.setPaused(true);
    } else {
      eng.setPaused(false);
      eng.setInputBlocked(overlay !== "none");
    }
  }, [overlay]);

  const pushNotification = useCallback((n: HudNotification) => {
    setNotifications((prev) => [...prev.slice(-5), n]);
    window.setTimeout(() => {
      setNotifications((prev) => prev.filter((x) => x.id !== n.id));
    }, 4200);
  }, []);

  const persistSave = useCallback(
    async (
      snapshot: SaveSnapshot,
      newEvents: Array<{ category: string; title: string; detail: string; island: string }>
    ) => {
      await fetch(`/api/saves/${snapshot.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...snapshot, newEvents }),
      });
    },
    []
  );

  const launchSave = useCallback(
    async (save: SaveSnapshot) => {
      if (!mountRef.current) return;
      engineRef.current?.dispose();
      engineRef.current = null;
      setLoading(true);
      setLoadProgress(0.05);
      setLoadLabel("Awakening the 3D engine…");
      setOverlay("none");
      setActiveNpc(null);

      const engine = new SovereignEngine(mountRef.current, {
        onHud: (snap) => setHud(snap),
        onNotify: pushNotification,
        onOpenNpc: (npc) => {
          setActiveNpc(npc);
          setOverlay("npc");
        },
        onOpenStorage: (tab) => {
          setInvTab(tab ?? "vault");
          setOverlay("inventory");
        },
        onToggleOverlay: (which) => {
          setOverlay((cur) => {
            if (cur === which) return "none";
            if (cur !== "none" && which === "pause") return "none";
            return which;
          });
        },
        onStateSync: (data) => setUiState(data),
        onSaveRequest: persistSave,
        onProgress: (r, lbl) => {
          setLoadProgress(r);
          setLoadLabel(lbl);
        },
        onReady: () => {
          setLoading(false);
          setScreen("playing");
        },
      });
      engineRef.current = engine;
      await engine.init(save);
    },
    [persistSave, pushNotification]
  );

  const handleContinue = async (saveId: number) => {
    setLoading(true);
    setLoadLabel("Loading chronicle from database…");
    try {
      const res = await fetch(`/api/saves/${saveId}`, { cache: "no-store" });
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      await launchSave(data.save);
    } catch {
      setLoading(false);
    }
  };

  const handleCreate = async (opts: {
    slotName: string;
    heroName: string;
    heroOutfit: "amana" | "araya";
  }) => {
    setLoading(true);
    setLoadLabel("Inscribing new chronicle…");
    try {
      const res = await fetch("/api/saves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(opts),
      });
      if (!res.ok) throw new Error("Failed");
      const data = await res.json();
      await launchSave(data.save);
    } catch {
      setLoading(false);
    }
  };

  const handleDelete = async (saveId: number) => {
    await fetch(`/api/saves/${saveId}`, { method: "DELETE" });
    fetchTitleData();
  };

  const handleExitToTitle = async () => {
    await engineRef.current?.triggerSave();
    engineRef.current?.dispose();
    engineRef.current = null;
    setHud(null);
    setOverlay("none");
    setScreen("title");
    fetchTitleData();
  };

  useEffect(() => {
    return () => {
      engineRef.current?.dispose();
    };
  }, []);

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#060b12]">
      {/* Full-viewport WebGL2 3D Canvas Host */}
      <div ref={mountRef} className="absolute inset-0 h-full w-full" />

      {/* Title Screen */}
      {screen === "title" && (
        <TitleScreen
          saves={saves}
          chronicle={chronicle}
          loading={loading}
          loadProgress={loadProgress}
          loadLabel={loadLabel}
          onContinue={handleContinue}
          onCreate={handleCreate}
          onDelete={handleDelete}
        />
      )}

      {/* Active Gameplay HUD */}
      {screen === "playing" && hud && overlay === "none" && (
        <GameHud
          hud={hud}
          notifications={notifications}
          showFps={uiState.settings.showFps}
          soundOn={uiState.settings.sound}
          onEquip={(id) => engineRef.current?.equipWeapon(id)}
          onSunburst={() => engineRef.current?.triggerSunburst()}
          onConch={() => engineRef.current?.triggerConch()}
          onInteract={() => engineRef.current?.triggerInteract()}
          onOpenOverlay={(w) => {
            if (w === "inventory") setInvTab("backpack");
            setOverlay(w);
          }}
          onToggleSound={() =>
            engineRef.current?.updateSettings({ sound: !uiState.settings.sound })
          }
        />
      )}

      {/* World Atlas */}
      {screen === "playing" && hud && overlay === "map" && (
        <WorldAtlas
          playerX={hud.playerX}
          playerZ={hud.playerZ}
          playerYaw={hud.playerYaw}
          waypoint={hud.waypoint}
          liberated={uiState.liberatedIslands}
          awakened={uiState.awakenedShrines}
          defeatedBosses={uiState.defeatedBosses}
          blessedSpirits={uiState.blessedSpirits}
          onSetWaypoint={(x, z, l) => engineRef.current?.setWaypoint(x, z, l)}
          onFastTravel={(id) => engineRef.current?.fastTravel(id)}
          onClose={() => setOverlay("none")}
        />
      )}

      {/* Inventory, Storage Vault, Ship Hold, Arsenal & Crafting */}
      {screen === "playing" && hud && overlay === "inventory" && (
        <InventoryModal
          initialTab={invTab}
          inventory={uiState.inventory}
          gold={uiState.gold}
          pearls={uiState.pearls}
          equippedWeapon={hud.equippedWeapon}
          unlockedWeapons={uiState.unlockedWeapons}
          onUse={(id) => engineRef.current?.useItem(id)}
          onTransfer={(id, from: ContainerType, to: ContainerType, qty) =>
            engineRef.current?.transferItem(id, from, to, qty)
          }
          onCraft={(rid) => engineRef.current?.craftRecipe(rid)}
          onEquipWeapon={(wid) => engineRef.current?.equipWeapon(wid)}
          onSell={(id) => engineRef.current?.sellItem(id)}
          onClose={() => setOverlay("none")}
        />
      )}

      {/* Quests & Codex */}
      {screen === "playing" && overlay === "quests" && (
        <QuestsCodexModal
          quests={uiState.quests}
          discoveredCodex={uiState.discoveredCodex}
          onAccept={(id) => engineRef.current?.acceptQuest(id)}
          onTrack={(id) => engineRef.current?.trackQuest(id)}
          onClose={() => setOverlay("none")}
        />
      )}

      {/* NPC Dialogue & Trade */}
      {screen === "playing" && overlay === "npc" && activeNpc && (
        <NpcDialogue
          npc={activeNpc}
          quests={uiState.quests}
          gold={uiState.gold}
          onAcceptQuest={(id) => engineRef.current?.acceptQuest(id)}
          onHeal={(b) => engineRef.current?.healPlayerFull(b)}
          onBuy={(id) => engineRef.current?.buyItem(id)}
          onOpenStorage={(tab) => {
            setInvTab(tab);
            setOverlay("inventory");
          }}
          onClose={() => {
            setActiveNpc(null);
            setOverlay("none");
          }}
        />
      )}

      {/* Pause & Settings */}
      {screen === "playing" && hud && overlay === "pause" && (
        <PauseMenu
          settings={uiState.settings}
          stats={uiState.stats}
          saving={hud.saving}
          onUpdateSettings={(s) => engineRef.current?.updateSettings(s)}
          onSave={() => engineRef.current?.triggerSave()}
          onResume={() => setOverlay("none")}
          onExitToTitle={handleExitToTitle}
        />
      )}
    </main>
  );
}
