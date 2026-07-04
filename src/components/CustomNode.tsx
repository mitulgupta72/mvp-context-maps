import React, { memo, useState } from "react";
import { Handle, Position, NodeProps, Node, useReactFlow } from "@xyflow/react";
import { useGraphStore, NodeData, isStrictBehaviorActiveForNode } from "../store/useGraphStore";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { Zap, Info, Check, ChevronDown, ChevronUp, Send, User, Maximize2, Lock, Unlock, EyeOff, LayoutGrid, Trash2, GitMerge, Loader2 } from "lucide-react";
import Markdown from "react-markdown";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const categoryConfig = {
  General: {
    color: "bg-white border-zinc-200 text-zinc-900 shadow-sm",
    icon: Zap,
    label: "Insight",
    fadeFrom: "from-white",
  },
  Merged: {
    color: "bg-orange-50 border-orange-200 text-orange-900 shadow-sm",
    icon: Zap,
    label: "Synthesis",
    fadeFrom: "from-orange-50",
  },
  Root: {
    color: "bg-blue-50 border-blue-200 text-blue-900 shadow-sm",
    icon: Info,
    label: "Core Context",
    fadeFrom: "from-blue-50",
  },
};

export const CustomNode = memo(({ id, data, selected }: NodeProps<Node<NodeData>>) => {
  const config = categoryConfig[data.category as keyof typeof categoryConfig] || categoryConfig.General;
  const nodes = useGraphStore((state) => state.nodes);
  const allowConcurrentBranching = useGraphStore((state) => state.allowConcurrentBranching);
  const pendingGenerations = useGraphStore((state) => state.pendingGenerations);
  const setBranchBehavior = useGraphStore((state) => state.setBranchBehavior);
  const { fitView } = useReactFlow();

  const { 
    isSelectionMode, 
    toggleNodeSelection, 
    toggleCollapse, 
    hiddenNodes, 
    edges, 
    onBranch,
    setChatLock,
    setChatMinimized,
    organizeChat,
    pruneNode,
    approveNode,
    deleteNode,
    toggleDragSubtree
  } = useGraphStore();
  const [branchPrompt, setBranchPrompt] = useState("");

  const parentEdge = edges.find(e => e.target === id);
  const parentNode = parentEdge ? nodes.find(n => n.id === parentEdge.source) : null;

  const hasChildren = edges.some(e => e.source === id);
  const isCollapsed = hasChildren && edges.filter(e => e.source === id).every(e => hiddenNodes.has(e.target));

  const handleBranchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!branchPrompt.trim() || !onBranch) return;
    onBranch(id, branchPrompt);
    setBranchPrompt("");
  };

  let customColor = config.color;
  let customFade = config.fadeFrom;
  if (data.status === "Approved") {
    customColor = "bg-emerald-50/95 border-emerald-300 text-emerald-950 shadow-md shadow-emerald-50/40 ring-1 ring-emerald-300";
    customFade = "from-emerald-50";
  } else if (data.status === "Pruned") {
    customColor = "bg-zinc-50 border-zinc-200 text-zinc-400 opacity-50";
    customFade = "from-zinc-50";
  }

  return (
    <div
      className={cn(
        "px-5 py-4 rounded-lg border shadow-sm transition-all duration-300 min-w-[320px] max-w-[420px] relative flex flex-col gap-3",
        customColor,
        selected ? "ring-2 ring-blue-500 scale-105 shadow-xl" : "hover:shadow-md hover:scale-[1.02]",
        data.status === "Generated" && "border-dashed opacity-80"
      )}
    >
      {data.isRoot && !isSelectionMode && (
        <div className="absolute -top-3.5 left-4 flex gap-1.5 z-40" onClick={e => e.stopPropagation()}>
          <button
            onClick={() => setChatLock(id, !data.isLocked)}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider transition-all shadow-sm border cursor-pointer",
              data.isLocked 
                ? "bg-amber-500 text-white border-amber-400 hover:bg-amber-600" 
                : "bg-white text-zinc-600 border-zinc-200 hover:bg-zinc-50"
            )}
            title={data.isLocked ? "Pinned (Will stay on board when generating/switching chats)" : "Pin to Canvas"}
          >
            {data.isLocked ? <Lock size={10} className="stroke-[2.5]" /> : <Unlock size={10} />}
            {data.isLocked ? "Pinned" : "Pin"}
          </button>
          
          <button
            onClick={() => organizeChat(id)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white text-zinc-600 border border-zinc-200 hover:bg-blue-50 hover:text-blue-600 hover:border-blue-200 transition-all shadow-sm cursor-pointer"
            title="Auto-arrange branch nodes cleanly underneath this root"
          >
            <LayoutGrid size={10} />
            Format
          </button>

          <button
            onClick={() => {
              const current = data.branchBehavior || "inherit";
              const next = current === "inherit" ? "strict" : current === "strict" ? "concurrent" : "inherit";
              setBranchBehavior(id, next);
            }}
            className={cn(
              "flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider transition-all shadow-sm border cursor-pointer",
              data.branchBehavior === "strict" 
                ? "bg-rose-500 text-white border-rose-400 hover:bg-rose-600" 
                : data.branchBehavior === "concurrent"
                ? "bg-indigo-650 bg-indigo-600 text-white border-indigo-500 hover:bg-indigo-700"
                : "bg-white text-zinc-650 border-zinc-200 hover:bg-zinc-50"
            )}
            title="Double-click or click to change branching rule: Inherited (Follow global) | Strict (lock on submit) | Concurrent (queue multiple)"
          >
            <GitMerge size={10} />
            Rule: {data.branchBehavior || "inherit"}
          </button>

          <button
            onClick={() => setChatMinimized(id, true)}
            className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold uppercase tracking-wider bg-white text-rose-600 border border-zinc-200 hover:bg-rose-50 hover:border-rose-200 transition-all shadow-sm cursor-pointer"
            title="Minimize this chat and store it in the history panel"
          >
            <EyeOff size={10} />
            Archive
          </button>
        </div>
      )}
      {isSelectionMode && (
        <div 
          onClick={(e) => {
            e.stopPropagation();
            toggleNodeSelection(id);
          }}
          className={cn(
            "absolute -top-3 -right-3 w-7 h-7 rounded-full border-2 flex items-center justify-center transition-all cursor-pointer z-50",
            selected 
              ? "bg-blue-500 border-blue-400 text-white scale-110 shadow-lg shadow-blue-500/40" 
              : "bg-white border-zinc-200 text-transparent hover:border-zinc-400"
          )}
        >
          <Check size={14} strokeWidth={3} />
        </div>
      )}

      {hasChildren && !isSelectionMode && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            toggleCollapse(id);
          }}
          className="absolute -bottom-3 left-1/2 -translate-x-1/2 w-6 h-6 rounded-full bg-white border border-zinc-200 flex items-center justify-center hover:bg-zinc-50 transition-all z-50 shadow-sm text-zinc-400 hover:text-zinc-600"
        >
          {isCollapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      )}

      <Handle type="target" position={Position.Top} className="w-2.5 h-2.5 bg-zinc-400 border-2 border-white rounded-full !z-50" />
      
      {/* Prompt Header */}
      <div className="flex items-start gap-2 pt-1 border-b border-black/5 pb-2">
        <div className="p-1.5 rounded-md bg-black/5">
          <User size={14} className="opacity-40 text-black" />
        </div>
        <div className="flex-1 overflow-hidden nodrag select-text cursor-text">
          <div className="flex items-center justify-between mb-0.5">
            <div className="flex items-center gap-1.5">
              <p className="text-[10px] font-bold uppercase tracking-widest opacity-40 text-black">Prompt</p>
              {parentNode && (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    fitView({ nodes: [parentNode], duration: 800 });
                  }}
                  className="flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-zinc-100/80 hover:bg-zinc-200/90 border border-zinc-200/50 hover:border-zinc-300 text-zinc-600 hover:text-zinc-900 text-[9px] font-bold cursor-pointer transition-all shadow-xs"
                  title={`Jump to Parent: ${parentNode.data.prompt}`}
                >
                  <span>↑</span> Parent
                </button>
              )}
            </div>
            {!isSelectionMode && <Maximize2 size={10} className="opacity-30 text-black" />}
          </div>
          <p className="text-xs font-semibold opacity-90 leading-tight line-clamp-2 text-zinc-800">
            {data.prompt}
          </p>
        </div>
      </div>

      {/* Response Body */}
      <div className="flex-1 overflow-hidden min-h-[120px] max-h-[220px] relative flex flex-col">
        <p className="text-[10px] font-bold uppercase tracking-widest opacity-40 mb-1.5 text-black">Snippet</p>
        <div className="flex-1 overflow-y-auto pr-1 pb-4 custom-scrollbar text-xs leading-relaxed text-zinc-700 select-none">
          <div className="markdown-body prose prose-zinc prose-xs">
            <Markdown>{data.response}</Markdown>
          </div>
        </div>
        <div className={cn("absolute bottom-0 left-0 right-0 h-6 bg-gradient-to-t to-transparent pointer-events-none", customFade)} />
      </div>

      {/* Interactive Node Action Buttons */}
      {!isSelectionMode && (
        <div className="flex items-center justify-between gap-1 border-t border-black/5 pt-2 mt-1 nodrag">
          <div className="flex items-center gap-1.5">
            {/* Approve */}
            {data.status !== "Approved" ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  approveNode(id);
                }}
                className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[10px] transition-all cursor-pointer shadow-sm shadow-emerald-100"
                title="Mark as Approved"
              >
                <Check size={10} strokeWidth={3} />
                Approve
              </button>
            ) : (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  // Toggle back to generated state
                  useGraphStore.setState({
                    nodes: useGraphStore.getState().nodes.map(n =>
                      n.id === id ? { ...n, data: { ...n.data, status: "Generated" as const } } : n
                    )
                  });
                }}
                className="flex items-center gap-1 px-2 py-1 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-800 font-bold text-[10px] border border-emerald-200 transition-all cursor-pointer"
                title="Approved (Click to revert)"
              >
                <Check size={10} strokeWidth={3} />
                Approved
              </button>
            )}

            {/* Prune */}
            {data.status !== "Pruned" ? (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  pruneNode(id);
                }}
                className="px-2 py-1 rounded bg-zinc-100 hover:bg-zinc-200 text-zinc-600 font-bold text-[10px] transition-all cursor-pointer border border-zinc-200"
                title="Mark as Pruned (Opacity reduced)"
              >
                Prune
              </button>
            ) : (
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  // Revert to generated state
                  useGraphStore.setState({
                    nodes: useGraphStore.getState().nodes.map(n =>
                      n.id === id ? { ...n, data: { ...n.data, status: "Generated" as const } } : n
                    )
                  });
                }}
                className="px-2 py-1 rounded bg-zinc-200 hover:bg-zinc-300 text-zinc-700 font-bold text-[10px] transition-all cursor-pointer border border-zinc-300"
                title="Pruned (Click to restore)"
              >
                Restore
              </button>
            )}
          </div>

          <div className="flex items-center gap-1">
            {/* Tree Drag Move Toggle */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                toggleDragSubtree(id);
              }}
              className={cn(
                "flex items-center gap-1 px-2 py-1 rounded transition-all cursor-pointer text-[10px] font-bold border",
                data.dragSubtree
                  ? "bg-blue-600 border-blue-500 text-white"
                  : "bg-white border-zinc-250 text-zinc-600 hover:bg-zinc-50"
              )}
              title={data.dragSubtree ? "Tree Drag Active (Dragging this will shift all children children recursively)" : "Enable Tree Move (Drag with descendants)"}
            >
              <GitMerge size={10} />
              Tree Drag
            </button>

            {/* Permanent Node Deletion */}
            <button
              onClick={(e) => {
                e.stopPropagation();
                deleteNode(id);
              }}
              className="p-1 rounded bg-rose-50 hover:bg-rose-100 text-rose-600 hover:text-rose-700 transition-all border border-rose-100 cursor-pointer"
              title="Delete this Node"
            >
              <Trash2 size={11} />
            </button>
          </div>
        </div>
      )}

      {/* Seed Input (Branching) */}
      {!isSelectionMode && data.status !== "Pruned" && (() => {
        const isStrict = isStrictBehaviorActiveForNode(id, nodes, allowConcurrentBranching);
        const isPending = !!pendingGenerations[id];

        if (isStrict && isPending) {
          return (
            <div className="mt-2 py-2 px-3 bg-blue-50 border border-blue-200 rounded-md flex items-center justify-center gap-2 text-blue-700 animate-pulse text-xs font-semibold select-none">
              <Loader2 className="animate-spin text-blue-500" size={12} />
              <span>Seeding branch context...</span>
            </div>
          );
        }

        return (
          <form 
            onSubmit={handleBranchSubmit}
            className="mt-2 relative group"
            onClick={e => e.stopPropagation()}
          >
            {isPending && (
              <div className="absolute -top-3.5 right-2 bg-emerald-50 text-emerald-700 border border-emerald-200 rounded px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wide flex items-center gap-1 animate-pulse select-none z-10 transition-all">
                <Loader2 className="animate-spin text-emerald-500" size={8} />
                <span>Generating Branch...</span>
              </div>
            )}
            <input
              type="text"
              value={branchPrompt}
              onChange={(e) => setBranchPrompt(e.target.value)}
              placeholder="Seed new branch..."
              className="w-full bg-zinc-50 border border-zinc-100 rounded-md py-2 pl-3 pr-10 text-xs focus:outline-none focus:ring-1 focus:ring-blue-500/30 transition-all placeholder:opacity-40 text-zinc-900"
            />
            <button
              type="submit"
              disabled={!branchPrompt.trim()}
              className="absolute right-1 top-1/2 -translate-y-1/2 p-1.5 rounded-md text-blue-500 hover:bg-blue-50 hover:text-blue-600 disabled:opacity-0 transition-all cursor-pointer"
            >
              <Send size={12} />
            </button>
          </form>
        );
      })()}

      <Handle type="source" position={Position.Bottom} className="w-2.5 h-2.5 bg-zinc-400 border-2 border-white rounded-full !z-50" />
    </div>
  );
});

CustomNode.displayName = "CustomNode";
