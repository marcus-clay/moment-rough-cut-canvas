import React, { useState, useEffect, useRef, useCallback } from 'react';
import { 
  Play, Pause, RotateCcw, Download, Wand2, Trash2, 
  GripVertical, Undo, Redo, Scissors, Settings, 
  ChevronRight, Layers, Volume2, Monitor, Film, 
  MoreHorizontal, ChevronDown, Maximize2, Move, 
  MousePointer2, Hand, ZoomIn, Sliders, Type,
  AlignLeft, Activity, Lock, Plus, Clock
} from 'lucide-react';

/**
 * CONFIGURATION VISUELLE & DONNÉES
 */
const ACCENT_COLOR = "bg-[#00d2fc]"; // Cyan "Cyberpunk/Native"
const TEXT_CLIP_COLOR = "from-fuchsia-900 to-fuchsia-800"; // Couleur distinctive pour les titres
const BG_DARK = "bg-[#0a0a0a]";
const PANEL_BG = "bg-[#141414]";
const BORDER_COLOR = "border-[#333333]";

const MOCK_RUSHES = [
  { id: 'rush_1', name: 'A001_C004_CITY_WIDE.mov', duration: 15, color: 'from-blue-900 to-blue-800', meta: '4K • 24fps' },
  { id: 'rush_2', name: 'A002_C012_INTERVIEW.mov', duration: 45, color: 'from-emerald-900 to-emerald-800', meta: '4K • 24fps' },
  { id: 'rush_3', name: 'B001_C001_PRODUCT.mov', duration: 8, color: 'from-rose-900 to-rose-800', meta: '1080p • 60fps' },
  { id: 'rush_4', name: 'B004_C022_TIMELAPSE.mov', duration: 12, color: 'from-amber-900 to-amber-800', meta: '4K • 120fps' },
  { id: 'rush_5', name: 'A003_C009_MEETING.mov', duration: 25, color: 'from-purple-900 to-purple-800', meta: '4K • 24fps' },
  { id: 'rush_6', name: 'D001_C005_DRONE.mov', duration: 20, color: 'from-cyan-900 to-cyan-800', meta: '4K • 60fps' },
];

/**
 * UTILITAIRES
 */
const formatTimecode = (seconds: number) => {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = Math.floor(seconds % 60);
  const f = Math.floor((seconds % 1) * 24); 
  return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}:${f.toString().padStart(2, '0')}`;
};

interface ClipData {
  uniqueId: string;
  sourceId: string; // 'text' pour les titres
  name: string;
  color: string;
  sourceDuration: number;
  trimIn: number;
  trimOut: number;
  track: 'V1' | 'V2' | 'A1';
  // Properties
  opacity: number;
  scale: number;
  positionX: number;
  positionY: number;
  volume: number;
  // Text specific
  textContent?: string;
  fontSize?: number;
}

/**
 * COMPOSANT PRINCIPAL
 */
export default function ProVideoWorkstation() {
  // --- ETATS ---
  const [rushes] = useState(MOCK_RUSHES);
  
  const [timeline, setTimeline] = useState<ClipData[]>([]);
  const [history, setHistory] = useState<ClipData[][]>([]);
  const [historyIndex, setHistoryIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [selectedClipId, setSelectedClipId] = useState<string | null>(null);
  const [draggedClipIndex, setDraggedClipIndex] = useState<number | null>(null);
  const [notification, setNotification] = useState<string | null>(null);
  const [activeTool, setActiveTool] = useState<'select' | 'cut' | 'hand' | 'text'>('select');

  // --- ÉTATS POUR LE RESIZING ---
  const [isResizing, setIsResizing] = useState(false);
  const [resizeState, setResizeState] = useState<{
    clipId: string | null,
    handle: 'left' | 'right' | null,
    startX: number,
    initialTrim: number
  }>({ clipId: null, handle: null, startX: 0, initialTrim: 0 });

  // Refs
  const leftMeterRef = useRef<HTMLDivElement>(null);
  const rightMeterRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef<number>();
  const previousTimeRef = useRef<number>();

  // --- LOGIQUE ---

  useEffect(() => {
    let maxTime = 0;
    const v1Clips = timeline.filter(c => c.track === 'V1');
    const v1Duration = v1Clips.reduce((acc, clip) => acc + (clip.trimOut - clip.trimIn), 0);
    const v2Clips = timeline.filter(c => c.track === 'V2');
    const v2Duration = v2Clips.reduce((acc, clip) => acc + (clip.trimOut - clip.trimIn), 0);
    setTotalDuration(Math.max(v1Duration, v2Duration));
  }, [timeline]);

  // Keyboard Shortcuts Handler
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).tagName === 'INPUT' || (e.target as HTMLElement).tagName === 'TEXTAREA') return;

      switch(e.code) {
        case 'Space':
          e.preventDefault();
          setIsPlaying(prev => !prev);
          break;
        case 'Delete':
        case 'Backspace':
          if (selectedClipId) deleteClip(selectedClipId);
          break;
        case 'KeyV':
          setActiveTool('select');
          showNotification("Tool: Selection (V)");
          break;
        case 'KeyC':
          setActiveTool('cut');
          showNotification("Tool: Razor (C)");
          break;
        case 'KeyH':
          setActiveTool('hand');
          showNotification("Tool: Hand (H)");
          break;
        case 'KeyT':
          setActiveTool('text');
          showNotification("Tool: Type (T)");
          break;
        case 'KeyZ':
          if (e.metaKey || e.ctrlKey) {
            e.preventDefault();
            if (e.shiftKey) handleRedo(); else handleUndo();
          }
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedClipId, historyIndex]);

  // --- RESIZING LOGIC (DRAG ON TIMELINE) ---
  const handleResizeStart = (e: React.MouseEvent, clip: ClipData, handle: 'left' | 'right') => {
    e.stopPropagation();
    e.preventDefault();
    setIsResizing(true);
    setResizeState({
      clipId: clip.uniqueId,
      handle: handle,
      startX: e.clientX,
      initialTrim: handle === 'left' ? clip.trimIn : clip.trimOut
    });
    showNotification(`Trimming ${handle}...`);
  };

  const handleResizeMove = useCallback((e: MouseEvent) => {
    if (!isResizing || !resizeState.clipId) return;

    const deltaPixels = e.clientX - resizeState.startX;
    const deltaTime = deltaPixels / 40; 
    
    setTimeline(prevTimeline => prevTimeline.map(clip => {
      if (clip.uniqueId !== resizeState.clipId) return clip;

      let newClip = { ...clip };

      if (resizeState.handle === 'left') {
        const newTrimIn = resizeState.initialTrim + deltaTime;
        if (newTrimIn >= 0 && newTrimIn < clip.trimOut - 0.5) {
          newClip.trimIn = newTrimIn;
        }
      } else {
        const newTrimOut = resizeState.initialTrim + deltaTime;
        if (newTrimOut <= clip.sourceDuration && newTrimOut > clip.trimIn + 0.5) {
          newClip.trimOut = newTrimOut;
        }
      }
      return newClip;
    }));
  }, [isResizing, resizeState]);

  const handleResizeEnd = useCallback(() => {
    if (isResizing) {
      setIsResizing(false);
      setResizeState({ clipId: null, handle: null, startX: 0, initialTrim: 0 });
    }
  }, [isResizing]);

  useEffect(() => {
    if (isResizing) {
      window.addEventListener('mousemove', handleResizeMove);
      window.addEventListener('mouseup', handleResizeEnd);
    } else {
      window.removeEventListener('mousemove', handleResizeMove);
      window.removeEventListener('mouseup', handleResizeEnd);
    }
    return () => {
      window.removeEventListener('mousemove', handleResizeMove);
      window.removeEventListener('mouseup', handleResizeEnd);
    };
  }, [isResizing, handleResizeMove, handleResizeEnd]);

  // --- TIMELINE EDITING ---
  const updateTimelineWithHistory = (newTimeline: ClipData[]) => {
    const newHistory = history.slice(0, historyIndex + 1);
    newHistory.push(newTimeline);
    setHistory(newHistory);
    setHistoryIndex(newHistory.length - 1);
    setTimeline(newTimeline);
  };

  const updateClipProperty = (id: string, prop: string, value: any) => {
    const newTimeline = timeline.map(clip => 
      clip.uniqueId === id ? { ...clip, [prop]: value } : clip
    );
    setTimeline(newTimeline);
  };

  const handleUndo = () => {
    if (historyIndex > 0) {
      setHistoryIndex(historyIndex - 1);
      setTimeline(history[historyIndex - 1]);
    }
  };

  const handleRedo = () => {
    if (historyIndex < history.length - 1) {
      setHistoryIndex(historyIndex + 1);
      setTimeline(history[historyIndex + 1]);
    }
  };

  const generateRoughCut = () => {
    setIsGenerating(true);
    setIsPlaying(false);
    setCurrentTime(0);

    setTimeout(() => {
      const newTimeline: ClipData[] = [];
      const usedRushes = [...rushes].sort(() => 0.5 - Math.random()).slice(0, 5);
      
      let currentId = 0;
      for (const rush of usedRushes) {
        const safeDuration = Math.min(rush.duration, 5); 
        const start = Math.floor((rush.duration - safeDuration) / 2);
        
        newTimeline.push({
          uniqueId: `clip_${Date.now()}_${currentId++}`,
          sourceId: rush.id,
          name: rush.name,
          color: rush.color,
          sourceDuration: rush.duration,
          trimIn: start,
          trimOut: start + safeDuration,
          track: 'V1',
          opacity: 100,
          scale: 100,
          positionX: 0,
          positionY: 0,
          volume: 0,
        });
      }

      updateTimelineWithHistory(newTimeline);
      setIsGenerating(false);
      showNotification("AI Sequence Generated");
    }, 800);
  };

  // --- ANIMATION LOOP ---
  const animate = (time: number) => {
    if (previousTimeRef.current !== undefined) {
      const deltaTime = (time - previousTimeRef.current) / 1000;
      setCurrentTime((prevTime) => {
        const nextTime = prevTime + deltaTime;
        if (nextTime >= totalDuration && totalDuration > 0) {
          setIsPlaying(false);
          return totalDuration;
        }
        return nextTime;
      });

      if (leftMeterRef.current && rightMeterRef.current) {
        const volume = Math.random() * 80 + 10; 
        leftMeterRef.current.style.height = `${volume}%`;
        rightMeterRef.current.style.height = `${Math.max(0, volume - (Math.random() * 10))}%`;
      }
    }
    previousTimeRef.current = time;
    if (isPlaying) {
      requestRef.current = requestAnimationFrame(animate);
    } else {
       if (leftMeterRef.current) leftMeterRef.current.style.height = '0%';
       if (rightMeterRef.current) rightMeterRef.current.style.height = '0%';
    }
  };

  useEffect(() => {
    if (isPlaying) {
      requestRef.current = requestAnimationFrame(animate);
    } else {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
      previousTimeRef.current = undefined;
    }
    return () => {
      if (requestRef.current) cancelAnimationFrame(requestRef.current);
    };
  }, [isPlaying, totalDuration]);

  // --- INTERACTION LOGIC ---
  const handleClipClick = (e: React.MouseEvent, clip: ClipData, index: number) => {
    e.stopPropagation();
    if (activeTool === 'select') {
      setSelectedClipId(clip.uniqueId);
      return;
    }
    if (activeTool === 'cut') {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const clickX = e.clientX - rect.left;
      const splitOffsetTime = clickX / 40;
      
      if (splitOffsetTime < 0.2 || splitOffsetTime > (clip.trimOut - clip.trimIn - 0.2)) {
         showNotification("Cut too close to edge");
         return;
      }
      const absoluteSplitPoint = clip.trimIn + splitOffsetTime;
      const clipLeft: ClipData = { ...clip, uniqueId: `${clip.uniqueId}_L_${Date.now()}`, trimOut: absoluteSplitPoint };
      const clipRight: ClipData = { ...clip, uniqueId: `${clip.uniqueId}_R_${Date.now()}`, trimIn: absoluteSplitPoint };
      const newTimeline = [...timeline];
      const clipGlobalIndex = timeline.findIndex(c => c.uniqueId === clip.uniqueId);
      newTimeline.splice(clipGlobalIndex, 1, clipLeft, clipRight);
      updateTimelineWithHistory(newTimeline);
      showNotification("Razor Split Applied");
      setActiveTool('select'); 
    }
  };

  const handleTrackClick = (trackName: 'V1' | 'V2') => {
    if (activeTool === 'text' && trackName === 'V2') {
       const newTextClip: ClipData = {
         uniqueId: `title_${Date.now()}`,
         sourceId: 'text',
         name: 'New Text Layer',
         color: TEXT_CLIP_COLOR,
         sourceDuration: 10,
         trimIn: 0,
         trimOut: 5, 
         track: 'V2',
         opacity: 100, scale: 100, positionX: 0, positionY: 0, volume: 0,
         textContent: "ENTER TEXT", fontSize: 60
       };
       updateTimelineWithHistory([...timeline, newTextClip]);
       setSelectedClipId(newTextClip.uniqueId);
       setActiveTool('select');
       showNotification("Text Layer Added");
    }
  };

  const handleDragStart = (id: string) => {
    const index = timeline.findIndex(c => c.uniqueId === id);
    setDraggedClipIndex(index);
  };
  
  const handleDrop = (targetId: string) => {
    if (draggedClipIndex === null) return;
    const targetIndex = timeline.findIndex(c => c.uniqueId === targetId);
    if (targetIndex === -1 || targetIndex === draggedClipIndex) return;
    if (timeline[draggedClipIndex].track !== timeline[targetIndex].track) return;
    const newTimeline = [...timeline];
    const [movedClip] = newTimeline.splice(draggedClipIndex, 1);
    newTimeline.splice(targetIndex, 0, movedClip);
    updateTimelineWithHistory(newTimeline);
    setDraggedClipIndex(null);
  };

  const deleteClip = (uniqueId: string) => {
    const newTimeline = timeline.filter(c => c.uniqueId !== uniqueId);
    updateTimelineWithHistory(newTimeline);
    if (selectedClipId === uniqueId) setSelectedClipId(null);
    showNotification("Clip deleted");
  };

  const showNotification = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 2000);
  };

  const getActiveClipsAtCurrentTime = () => {
    const activeClips: { v1: ClipData | null, v2: ClipData | null } = { v1: null, v2: null };
    
    let timeCursor = 0;
    const v1Clips = timeline.filter(c => c.track === 'V1');
    for (const clip of v1Clips) {
      const duration = clip.trimOut - clip.trimIn;
      if (currentTime >= timeCursor && currentTime < timeCursor + duration) {
        activeClips.v1 = clip;
        break;
      }
      timeCursor += duration;
    }

    timeCursor = 0;
    const v2Clips = timeline.filter(c => c.track === 'V2');
    for (const clip of v2Clips) {
      const duration = clip.trimOut - clip.trimIn;
      if (currentTime >= timeCursor && currentTime < timeCursor + duration) {
        activeClips.v2 = clip;
        break;
      }
      timeCursor += duration;
    }
    return activeClips;
  };

  const { v1: activeV1, v2: activeV2 } = getActiveClipsAtCurrentTime();
  const selectedClipData = timeline.find(c => c.uniqueId === selectedClipId);

  return (
    <div className={`flex flex-col h-screen ${BG_DARK} text-[#d4d4d4] font-sans overflow-hidden select-none ${isResizing ? 'cursor-ew-resize' : ''}`}>
      
      {/* HEADER */}
      <header className={`h-10 ${PANEL_BG} border-b ${BORDER_COLOR} flex items-center justify-between px-3 text-xs z-50`}>
        <div className="flex items-center space-x-4">
          <div className="flex items-center space-x-2 text-white font-bold tracking-wider">
            <div className={`w-3 h-3 ${ACCENT_COLOR} rounded-sm shadow-[0_0_8px_rgba(0,210,252,0.6)]`}></div>
            <span>ROUGH-CUT <span className="font-light text-neutral-500">PRO</span></span>
          </div>
          <nav className="flex space-x-4 text-neutral-400">
            {['File', 'Edit', 'Clip', 'Sequence', 'View', 'Window', 'Help'].map(item => (
               <span key={item} className="hover:text-white cursor-pointer transition-colors">{item}</span>
            ))}
          </nav>
        </div>
        <div className="flex items-center space-x-3">
          <div className="text-[10px] font-mono text-neutral-500">CPU: 14% | RAM: 4.2GB</div>
          <div className="flex items-center space-x-1 bg-[#222] px-2 py-0.5 rounded border border-[#333]">
             <span className="w-2 h-2 rounded-full bg-green-500 animate-pulse"></span>
             <span className="text-[10px] text-neutral-400 uppercase tracking-wide">Online</span>
          </div>
        </div>
      </header>

      <main className="flex-1 flex overflow-hidden">
        
        {/* COL 1: BIN */}
        <aside className={`w-[260px] flex flex-col border-r ${BORDER_COLOR} ${PANEL_BG}`}>
          <div className={`h-9 border-b ${BORDER_COLOR} flex items-center justify-between px-3 bg-[#1a1a1a]`}>
            <div className="flex items-center space-x-2 text-xs font-semibold uppercase tracking-wider text-neutral-400">
              <Film size={12} />
              <span>Bin: Master</span>
            </div>
          </div>
          
          <div className="flex-1 overflow-y-auto p-2 space-y-1 custom-scrollbar">
             <input type="text" placeholder="Filter bin..." className="w-full mb-2 bg-[#0a0a0a] border border-[#333] rounded-sm text-xs px-2 py-1 focus:border-[#00d2fc] focus:outline-none text-white placeholder-neutral-600" />
            {rushes.map((rush) => (
              <div key={rush.id} className="group flex bg-[#1e1e1e] border border-transparent hover:border-[#444] rounded-sm overflow-hidden cursor-pointer h-14 transition-all hover:bg-[#252525]">
                <div className={`w-16 bg-gradient-to-br ${rush.color} relative`}>
                   <div className="absolute bottom-0 right-0 bg-black/70 text-[9px] px-1 text-white font-mono">{formatTimecode(rush.duration).substring(3,8)}</div>
                </div>
                <div className="flex-1 p-2 flex flex-col justify-center min-w-0">
                   <div className="text-[11px] font-medium text-neutral-200 truncate font-mono tracking-tight">{rush.name}</div>
                   <div className="flex justify-between items-center mt-1">
                      <span className="text-[9px] text-neutral-500">{rush.meta.split('•')[0]}</span>
                      <button 
                        onClick={() => updateTimelineWithHistory([...timeline, { 
                          uniqueId: `clip_${Date.now()}`, 
                          sourceId: rush.id, name: rush.name, color: rush.color, sourceDuration: rush.duration, trimIn: 0, trimOut: rush.duration, track: 'V1',
                          opacity: 100, scale: 100, positionX: 0, positionY: 0, volume: 0 
                        }])} 
                        className="opacity-0 group-hover:opacity-100 text-[#00d2fc] hover:bg-[#00d2fc]/10 p-0.5 rounded"
                      >
                        <Plus size={14} />
                      </button>
                   </div>
                </div>
              </div>
            ))}
          </div>
        </aside>

        {/* COL 2: VIEWER + TIMELINE */}
        <div className="flex-1 flex flex-col min-w-0">
          
          {/* VIEWER */}
          <div className={`h-[55%] flex border-b ${BORDER_COLOR}`}>
             <div className="flex-1 bg-[#0a0a0a] relative flex flex-col group">
                <div className="absolute top-2 left-3 z-10 flex space-x-4 text-[10px] font-mono text-neutral-500 pointer-events-none">
                  <span className="text-white">PROGRAM</span>
                  <span>TC: {formatTimecode(currentTime)}</span>
                </div>

                <div className="flex-1 flex items-center justify-center p-4 relative overflow-hidden">
                   <div className="absolute inset-0 opacity-5 pointer-events-none" style={{ backgroundImage: 'radial-gradient(#444 1px, transparent 1px)', backgroundSize: '20px 20px' }}></div>
                   <div className="aspect-video w-full max-w-3xl bg-black border border-[#222] shadow-2xl relative overflow-hidden group-hover:border-[#333] transition-colors">
                     {activeV1 ? (
                       <div 
                        className={`absolute inset-0 flex items-center justify-center bg-gradient-to-br ${activeV1.color}`}
                        style={{ opacity: activeV1.opacity / 100, transform: `scale(${activeV1.scale / 100}) translate(${activeV1.positionX}px, ${activeV1.positionY}px)` }}
                       >
                          <div className="text-center mix-blend-overlay">
                            <h1 className="text-6xl font-black text-white tracking-tighter uppercase opacity-80">{activeV1.name.split('_')[0]}</h1>
                          </div>
                       </div>
                     ) : ( <div className="absolute inset-0 bg-black"></div> )}

                     {activeV2 && (
                       <div className="absolute inset-0 flex items-center justify-center pointer-events-none z-20" style={{ opacity: activeV2.opacity / 100, transform: `translate(${activeV2.positionX}px, ${activeV2.positionY}px)` }}>
                          <h2 className="font-bold text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.8)]" style={{ fontSize: `${activeV2.fontSize || 60}px`, transform: `scale(${activeV2.scale / 100})` }}>
                            {activeV2.textContent}
                          </h2>
                       </div>
                     )}

                     {isGenerating && (
                       <div className="absolute inset-0 flex flex-col items-center justify-center bg-black z-30">
                         <div className={`w-8 h-8 border-2 border-transparent border-t-[#00d2fc] rounded-full animate-spin mb-3`}></div>
                         <p className="text-[#00d2fc] font-mono text-xs uppercase tracking-widest animate-pulse">Processing...</p>
                       </div>
                     )}
                     
                     {timeline.length === 0 && !isGenerating && (
                       <div className="absolute inset-0 flex flex-col items-center justify-center text-neutral-600 z-10">
                         <div className="mb-2">NO SIGNAL</div>
                         <button onClick={generateRoughCut} className="bg-[#222] px-3 py-1 rounded border border-[#333] text-xs hover:border-[#00d2fc] text-[#00d2fc] hover:bg-[#00d2fc]/10 transition">Auto-Assemble</button>
                       </div>
                     )}
                   </div>
                </div>

                <div className="h-10 bg-[#141414] border-t border-[#222] flex items-center justify-between px-4">
                  <div className="flex items-center space-x-1 text-neutral-500">
                     <Monitor size={14} className={isGenerating ? "text-yellow-500 animate-pulse" : "text-[#00d2fc]"} />
                     <span className="text-[10px] font-mono">1080p HQ</span>
                  </div>
                  <div className="flex items-center space-x-3">
                     <button onClick={() => { setIsPlaying(false); setCurrentTime(0); }} className="text-neutral-400 hover:text-white"><RotateCcw size={14} /></button>
                     <button onClick={() => setIsPlaying(!isPlaying)} className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${isPlaying ? 'bg-[#00d2fc] text-black' : 'bg-[#333] text-white'}`}>
                       {isPlaying ? <Pause size={14} fill="currentColor" /> : <Play size={14} fill="currentColor" className="ml-0.5" />}
                     </button>
                  </div>
                  <div className="w-20"></div>
                </div>
             </div>

             {/* COL 3: INSPECTOR */}
             <div className={`w-[280px] border-l ${BORDER_COLOR} ${PANEL_BG} flex flex-col`}>
               <div className="h-9 border-b border-[#333] flex text-[10px] font-bold text-neutral-500 uppercase tracking-wider">
                  <div className="flex-1 flex items-center justify-center bg-[#1a1a1a] text-white border-b-2 border-[#00d2fc]">Inspector</div>
                  <div className="flex-1 flex items-center justify-center hover:bg-[#1a1a1a] cursor-pointer">Export</div>
               </div>

               <div className="flex-1 overflow-y-auto p-4 space-y-6">
                  {selectedClipId && selectedClipData ? (
                    <>
                      <div className="space-y-1">
                        <div className="flex items-center justify-between border-b border-[#333] pb-1 mb-2">
                           <div className="text-[10px] font-mono text-[#00d2fc] truncate max-w-[150px]">{selectedClipData.name}</div>
                           <div className="text-[9px] text-neutral-500">{selectedClipData.track}</div>
                        </div>

                        {/* TIMING CONTROLS */}
                        <div className="bg-[#1a1a1a] p-2 rounded-sm border border-[#333] mb-4 space-y-2">
                            <div className="flex items-center space-x-2 text-[10px] text-neutral-400 font-bold uppercase mb-1">
                                <Clock size={12} />
                                <span>Timing Source</span>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                                <div>
                                    <label className="text-[9px] text-neutral-500 block">In Point (s)</label>
                                    <input 
                                        type="number" 
                                        step="0.1"
                                        className="w-full bg-black border border-[#333] rounded text-xs px-1 py-0.5 text-white focus:border-[#00d2fc] outline-none font-mono"
                                        value={Math.round(selectedClipData.trimIn * 100) / 100}
                                        onChange={(e) => {
                                            const val = parseFloat(e.target.value);
                                            if (val >= 0 && val < selectedClipData.trimOut) updateClipProperty(selectedClipId, 'trimIn', val);
                                        }}
                                    />
                                </div>
                                <div>
                                    <label className="text-[9px] text-neutral-500 block">Out Point (s)</label>
                                    <input 
                                        type="number" 
                                        step="0.1"
                                        className="w-full bg-black border border-[#333] rounded text-xs px-1 py-0.5 text-white focus:border-[#00d2fc] outline-none font-mono"
                                        value={Math.round(selectedClipData.trimOut * 100) / 100}
                                        onChange={(e) => {
                                            const val = parseFloat(e.target.value);
                                            if (val > selectedClipData.trimIn && val <= selectedClipData.sourceDuration) updateClipProperty(selectedClipId, 'trimOut', val);
                                        }}
                                    />
                                </div>
                            </div>
                            <div className="flex justify-between items-center pt-1 border-t border-[#333] mt-1">
                                <span className="text-[9px] text-neutral-500">Duration</span>
                                <span className="text-[10px] font-mono text-[#00d2fc]">
                                    {(selectedClipData.trimOut - selectedClipData.trimIn).toFixed(2)}s
                                </span>
                            </div>
                        </div>

                        {selectedClipData.sourceId === 'text' && (
                          <div className="bg-[#1a1a1a] p-2 rounded-sm border border-[#333] mb-4 space-y-3">
                             <div className="text-[10px] text-neutral-400 font-bold uppercase">Text Content</div>
                             <textarea 
                               className="w-full bg-black border border-[#333] rounded text-xs p-1 text-white focus:border-[#00d2fc] outline-none"
                               rows={2}
                               value={selectedClipData.textContent}
                               onChange={(e) => updateClipProperty(selectedClipId, 'textContent', e.target.value)}
                             />
                             <div className="flex items-center justify-between text-[10px] text-neutral-400">
                               <span>Font Size</span>
                               <span className="font-mono text-white">{selectedClipData.fontSize}px</span>
                             </div>
                             <input type="range" min="20" max="200" value={selectedClipData.fontSize} onChange={(e) => updateClipProperty(selectedClipId, 'fontSize', parseInt(e.target.value))} className="w-full h-1 bg-[#333] rounded-lg appearance-none cursor-pointer accent-[#00d2fc]" />
                          </div>
                        )}
                        
                        <div className="space-y-3">
                           <div className="flex items-center justify-between text-[10px] text-neutral-400">
                             <span>Scale</span>
                             <span className="font-mono text-white">{selectedClipData.scale}%</span>
                           </div>
                           <input type="range" min="10" max="200" value={selectedClipData.scale} onChange={(e) => updateClipProperty(selectedClipId, 'scale', parseInt(e.target.value))} className="w-full h-1 bg-[#333] rounded-lg appearance-none cursor-pointer accent-[#00d2fc]" />

                           <div className="flex items-center justify-between text-[10px] text-neutral-400">
                             <span>Position X</span>
                             <span className="font-mono text-white">{selectedClipData.positionX}</span>
                           </div>
                           <input type="range" min="-300" max="300" value={selectedClipData.positionX} onChange={(e) => updateClipProperty(selectedClipId, 'positionX', parseInt(e.target.value))} className="w-full h-1 bg-[#333] rounded-lg appearance-none cursor-pointer accent-[#00d2fc]" />
                           
                           <div className="flex items-center justify-between text-[10px] text-neutral-400">
                             <span>Position Y</span>
                             <span className="font-mono text-white">{selectedClipData.positionY}</span>
                           </div>
                           <input type="range" min="-200" max="200" value={selectedClipData.positionY} onChange={(e) => updateClipProperty(selectedClipId, 'positionY', parseInt(e.target.value))} className="w-full h-1 bg-[#333] rounded-lg appearance-none cursor-pointer accent-[#00d2fc]" />
                        </div>
                      </div>

                      <div className="space-y-3 pt-4 border-t border-[#222]">
                         <div className="flex items-center justify-between text-[10px] text-neutral-400">
                             <span>Opacity</span>
                             <span className="font-mono text-white">{selectedClipData.opacity}%</span>
                           </div>
                           <input type="range" min="0" max="100" value={selectedClipData.opacity} onChange={(e) => updateClipProperty(selectedClipId, 'opacity', parseInt(e.target.value))} className="w-full h-1 bg-[#333] rounded-lg appearance-none cursor-pointer accent-[#00d2fc]" />
                      </div>
                    </>
                  ) : (
                    <div className="h-full flex flex-col items-center justify-center text-neutral-600 space-y-2">
                       <Sliders size={32} strokeWidth={1} />
                       <p className="text-xs">No Clip Selected</p>
                    </div>
                  )}
               </div>

               <div className="h-32 border-t border-[#333] bg-[#0a0a0a] p-3 flex justify-center space-x-3">
                  <div className="w-4 bg-[#1a1a1a] rounded-sm relative overflow-hidden flex flex-col-reverse">
                     <div className="absolute inset-0 flex flex-col justify-between py-1 px-0.5 opacity-30 z-10 pointer-events-none">{[...Array(8)].map((_,i) => <div key={i} className="h-px bg-white w-full"></div>)}</div>
                     <div ref={leftMeterRef} className="w-full bg-gradient-to-t from-green-500 via-yellow-500 to-red-500 opacity-90 transition-all duration-75 ease-out h-0"></div>
                  </div>
                  <div className="w-4 bg-[#1a1a1a] rounded-sm relative overflow-hidden flex flex-col-reverse">
                     <div className="absolute inset-0 flex flex-col justify-between py-1 px-0.5 opacity-30 z-10 pointer-events-none">{[...Array(8)].map((_,i) => <div key={i} className="h-px bg-white w-full"></div>)}</div>
                     <div ref={rightMeterRef} className="w-full bg-gradient-to-t from-green-500 via-yellow-500 to-red-500 opacity-90 transition-all duration-75 ease-out h-0"></div>
                  </div>
               </div>
             </div>
          </div>

          {/* TIMELINE */}
          <div className="flex-1 bg-[#111] flex flex-col relative z-0">
            <div className="h-10 bg-[#161616] border-b border-[#333] flex items-center justify-between px-2">
               <div className="flex items-center space-x-1">
                  {[
                    { id: 'select', icon: MousePointer2, label: 'Selection (V)' },
                    { id: 'cut', icon: Scissors, label: 'Razor (C)' },
                    { id: 'text', icon: Type, label: 'Type (T)' },
                    { id: 'hand', icon: Hand, label: 'Hand (H)' },
                  ].map(tool => (
                    <button 
                      key={tool.id}
                      onClick={() => setActiveTool(tool.id as any)}
                      title={tool.label}
                      className={`p-1.5 rounded-sm transition-all ${activeTool === tool.id ? 'bg-[#00d2fc] text-black shadow-[0_0_8px_rgba(0,210,252,0.4)]' : 'text-neutral-400 hover:text-white hover:bg-[#333]'}`}
                    >
                      <tool.icon size={15} />
                    </button>
                  ))}
                  <div className="w-px h-4 bg-[#333] mx-2"></div>
                  <div className="flex items-center space-x-1 text-neutral-400">
                     <div className="p-1.5 hover:bg-[#333] rounded-sm cursor-pointer"><Undo size={14} onClick={handleUndo} /></div>
                     <div className="p-1.5 hover:bg-[#333] rounded-sm cursor-pointer"><Redo size={14} onClick={handleRedo} /></div>
                  </div>
               </div>
               <div className="flex items-center space-x-2 text-neutral-400">
                  <div className="p-1.5 rounded-sm cursor-pointer text-[#00d2fc]"><Activity size={14} /></div>
                  <div className="flex items-center space-x-1 bg-[#0a0a0a] border border-[#333] rounded px-2 py-0.5 ml-2">
                     <ZoomIn size={12} />
                     <span className="text-[10px]">100%</span>
                  </div>
               </div>
            </div>

            <div className="flex-1 relative overflow-hidden flex flex-col">
              <div className="h-6 bg-[#161616] border-b border-[#333] relative overflow-hidden">
                 <div className="absolute inset-0 flex text-[9px] font-mono text-neutral-600 pt-0.5 select-none" style={{ left: -currentTime * 40 + 'px' }}>
                    {Array.from({ length: 150 }).map((_, i) => (
                      <div key={i} className="flex-shrink-0 w-[200px] border-l border-[#333] pl-1 relative">
                        {formatTimecode(i * 5).substring(3, 8)}
                      </div>
                    ))}
                 </div>
              </div>

              <div className="flex-1 overflow-x-auto overflow-y-hidden custom-scrollbar bg-[#0f0f10] relative">
                 <div className="absolute top-0 bottom-0 z-40 w-px bg-[#00d2fc] pointer-events-none shadow-[0_0_8px_rgba(0,210,252,0.8)]" style={{ left: `calc(16px + ${currentTime * 40}px)` }}>
                   <div className="w-0 h-0 border-l-[5px] border-l-transparent border-r-[5px] border-r-transparent border-t-[8px] border-t-[#00d2fc] -ml-[4.5px]"></div>
                 </div>

                 {/* V2 */}
                 <div className="h-16 mt-2 px-4 relative min-w-max group/track border-b border-[#222]" onClick={() => handleTrackClick('V2')}>
                    <div className="absolute left-0 top-0 bottom-0 w-4 border-r border-[#222] bg-[#141414] z-10 flex flex-col items-center justify-center text-[9px] font-bold text-fuchsia-500 group-hover/track:text-fuchsia-400">V2</div>
                    {activeTool === 'text' && (
                       <div className="absolute inset-0 bg-fuchsia-900/10 cursor-text flex items-center justify-center opacity-0 group-hover/track:opacity-100 pointer-events-none">
                          <span className="text-xs text-fuchsia-500 font-mono">CLICK TO ADD TEXT</span>
                       </div>
                    )}
                    <div className="flex items-start h-full pt-1 ml-2 relative">
                      {timeline.filter(c => c.track === 'V2').map((clip, idx) => {
                         const width = (clip.trimOut - clip.trimIn) * 40;
                         const isSelected = selectedClipId === clip.uniqueId;
                         return (
                          <div 
                            key={clip.uniqueId}
                            draggable
                            onDragStart={() => handleDragStart(clip.uniqueId)}
                            onDrop={() => handleDrop(clip.uniqueId)}
                            onClick={(e) => handleClipClick(e, clip, idx)}
                            style={{ width: `${width}px` }}
                            className={`relative group h-12 mr-[1px] cursor-pointer overflow-hidden rounded-sm transition-all ${isSelected ? 'ring-1 ring-fuchsia-500 z-20 brightness-110' : 'brightness-90 hover:brightness-100'}`}
                          >
                            <div className={`absolute inset-0 bg-gradient-to-r ${clip.color} opacity-70`}></div>
                            <div className="absolute inset-0 flex items-center justify-center"><span className="text-[10px] font-bold text-white truncate px-2">{clip.textContent}</span></div>
                            {activeTool === 'cut' && (<div className="absolute inset-0 cursor-crosshair hover:bg-white/10 z-30 flex items-center justify-center opacity-0 hover:opacity-100"><div className="h-full w-px bg-red-500 border-l border-dashed border-white"></div></div>)}
                            {isSelected && activeTool === 'select' && (
                              <>
                                <div className="absolute left-0 top-0 bottom-0 w-3 bg-fuchsia-500/50 cursor-w-resize hover:bg-fuchsia-500 z-50 flex items-center justify-center" onMouseDown={(e) => handleResizeStart(e, clip, 'left')}><div className="h-4 w-px bg-black/50"></div></div>
                                <div className="absolute right-0 top-0 bottom-0 w-3 bg-fuchsia-500/50 cursor-e-resize hover:bg-fuchsia-500 z-50 flex items-center justify-center" onMouseDown={(e) => handleResizeStart(e, clip, 'right')}><div className="h-4 w-px bg-black/50"></div></div>
                              </>
                            )}
                          </div>
                         );
                      })}
                    </div>
                 </div>

                 {/* V1 */}
                 <div className="h-24 mt-1 px-4 relative min-w-max group/track border-b border-[#222]">
                    <div className="absolute left-0 top-0 bottom-0 w-4 border-r border-[#222] bg-[#141414] z-10 flex flex-col items-center justify-center text-[9px] font-bold text-neutral-600 group-hover/track:text-neutral-400">V1</div>
                    <div className="flex items-start h-full pt-1 ml-2">
                      {timeline.filter(c => c.track === 'V1').map((clip, idx) => {
                         const width = (clip.trimOut - clip.trimIn) * 40;
                         const isSelected = selectedClipId === clip.uniqueId;
                         return (
                          <div 
                            key={clip.uniqueId}
                            draggable
                            onDragStart={() => handleDragStart(clip.uniqueId)}
                            onDrop={() => handleDrop(clip.uniqueId)}
                            onClick={(e) => handleClipClick(e, clip, idx)}
                            style={{ width: `${width}px` }}
                            className={`relative group h-20 mr-[1px] cursor-pointer overflow-hidden rounded-sm transition-all ${isSelected ? `ring-1 ring-[#00d2fc] z-20 brightness-110` : 'brightness-90 hover:brightness-100'}`}
                          >
                            <div className={`absolute inset-0 bg-gradient-to-r ${clip.color} opacity-80`}></div>
                            <div className="absolute top-0 left-0 right-0 h-4 bg-black/40 px-1 flex items-center justify-between"><span className="text-[9px] font-mono text-white/90 truncate w-3/4">{clip.name}</span></div>
                            <div className="absolute inset-0 top-4 flex opacity-20 pointer-events-none"><div className="w-8 h-full bg-black/50 border-r border-white/10"></div><div className="flex-1"></div><div className="w-8 h-full bg-black/50 border-l border-white/10"></div></div>
                            {activeTool === 'cut' && (<div className="absolute inset-0 cursor-crosshair hover:bg-white/10 z-30 flex items-center justify-center opacity-0 hover:opacity-100"><div className="h-full w-px bg-red-500 border-l border-dashed border-white"></div></div>)}
                            
                            {/* POIGNÉES DE REDIMENSIONNEMENT */}
                            {isSelected && activeTool === 'select' && (
                              <>
                                <div 
                                  className="absolute left-0 top-0 bottom-0 w-3 bg-[#00d2fc]/50 cursor-w-resize hover:bg-[#00d2fc] z-50 flex items-center justify-center group/handle transition-colors"
                                  onMouseDown={(e) => handleResizeStart(e, clip, 'left')}
                                >
                                   <div className="h-4 w-px bg-black/50 group-hover/handle:bg-black"></div>
                                </div>
                                <div 
                                  className="absolute right-0 top-0 bottom-0 w-3 bg-[#00d2fc]/50 cursor-e-resize hover:bg-[#00d2fc] z-50 flex items-center justify-center group/handle transition-colors"
                                  onMouseDown={(e) => handleResizeStart(e, clip, 'right')}
                                >
                                   <div className="h-4 w-px bg-black/50 group-hover/handle:bg-black"></div>
                                </div>
                              </>
                            )}
                          </div>
                         );
                      })}
                    </div>
                 </div>

                 {/* A1 */}
                 <div className="h-16 mt-1 px-4 relative min-w-max border-t border-[#222]">
                    <div className="absolute left-0 top-0 bottom-0 w-4 border-r border-[#222] bg-[#141414] z-10 flex flex-col items-center justify-center text-[9px] font-bold text-neutral-600">A1</div>
                    <div className="flex items-start h-full pt-1 ml-2 opacity-60">
                      {timeline.filter(c => c.track === 'V1').map((clip) => (
                         <div key={`audio_${clip.uniqueId}`} style={{ width: `${(clip.trimOut - clip.trimIn) * 40}px` }} className={`h-12 bg-[#1a3a3a] border border-[#2a4a4a] mr-[1px] relative rounded-sm ${selectedClipId === clip.uniqueId ? 'border-[#00d2fc]/50' : ''}`}>
                            <div className="absolute inset-x-0 bottom-0 top-0 flex items-center justify-center space-x-px px-1 overflow-hidden">{Array.from({ length: Math.ceil(((clip.trimOut - clip.trimIn) * 40) / 3) }).map((_, i) => (<div key={i} className="flex-1 bg-[#4a7a7a]" style={{ height: `${Math.random() * 80}%` }}></div>))}</div>
                         </div>
                      ))}
                    </div>
                 </div>
              </div>
            </div>
          </div>
        </div>
      </main>

      {notification && (
        <div className="absolute bottom-10 right-10 bg-[#1a1a1a] border border-[#00d2fc] text-[#00d2fc] px-4 py-2 rounded-sm shadow-2xl flex items-center space-x-2 text-xs font-bold z-50 tracking-wide uppercase animate-in slide-in-from-right-10 fade-in">
           <Activity size={14} />
           <span>{notification}</span>
        </div>
      )}
    </div>
  );
}