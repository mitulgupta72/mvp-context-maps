import React, { useCallback, useState, useEffect, useRef } from "react";
import {
  ReactFlow,
  Background,
  Controls,
  Panel,
  useReactFlow,
  ReactFlowProvider,
  SelectionMode,
  BackgroundVariant,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { useGraphStore, NodeData } from "../store/useGraphStore";
import { CustomNode } from "./CustomNode";
import { 
  Search, Plus, Trash2, Check, ChevronRight, Loader2, Zap, 
  GitMerge, MousePointer2, Hand, MessageSquare, History, X,
  Settings2, ArrowLeft, Maximize2, Lock, Unlock, Eye, EyeOff, Compass, MapPin, Copy
} from "lucide-react";
import { v4 as uuidv4 } from "uuid";
import { initMap, branchContext, mergeContexts } from "../lib/gemini";
import { Drawer } from "vaul";
import Markdown from "react-markdown";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { auth, db, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged, signInWithPopup, googleProvider, isPlaceholder } from "../lib/firebase";
import { doc, setDoc, getDocFromServer } from "firebase/firestore";

function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const nodeTypes = {
  custom: CustomNode,
};

function GraphInner() {
  const nodes = useGraphStore((state) => state.nodes);
  const edges = useGraphStore((state) => state.edges);
  const isSelectionMode = useGraphStore((state) => state.isSelectionMode);
  const hiddenNodes = useGraphStore((state) => state.hiddenNodes);
  const onNodesChange = useGraphStore((state) => state.onNodesChange);
  const onEdgesChange = useGraphStore((state) => state.onEdgesChange);
  const onConnect = useGraphStore((state) => state.onConnect);
  const addNodes = useGraphStore((state) => state.addNodes);
  const addEdges = useGraphStore((state) => state.addEdges);
  const pruneNode = useGraphStore((state) => state.pruneNode);
  const approveNode = useGraphStore((state) => state.approveNode);
  const setSelectionMode = useGraphStore((state) => state.setSelectionMode);
  const resetGraph = useGraphStore((state) => state.resetGraph);
  const setOnBranch = useGraphStore((state) => state.setOnBranch);

  const allowConcurrentBranching = useGraphStore((state) => state.allowConcurrentBranching);
  const autoFocusNewNode = useGraphStore((state) => state.autoFocusNewNode);
  const pendingGenerations = useGraphStore((state) => state.pendingGenerations);
  const setPendingGeneration = useGraphStore((state) => state.setPendingGeneration);
  const setAllowConcurrentBranching = useGraphStore((state) => state.setAllowConcurrentBranching);
  const setAutoFocusNewNode = useGraphStore((state) => state.setAutoFocusNewNode);
  const setBranchBehavior = useGraphStore((state) => state.setBranchBehavior);

  const dragStartPositions = useRef<Record<string, { x: number; y: number }>>({});

  const onNodeDragStart = useCallback((event: React.MouseEvent, node: any) => {
    if (node.data?.dragSubtree) {
      dragStartPositions.current = {};
      
      const getChildren = (id: string): string[] => {
        return edges.filter(e => e.source === id).map(e => e.target);
      };
      
      const descendants: string[] = [];
      const queue = [...getChildren(node.id)];
      while (queue.length > 0) {
        const current = queue.shift()!;
        if (!descendants.includes(current)) {
          descendants.push(current);
          queue.push(...getChildren(current));
        }
      }
      
      [node.id, ...descendants].forEach(id => {
        const foundNode = nodes.find(n => n.id === id);
        if (foundNode) {
          dragStartPositions.current[id] = { ...foundNode.position };
        }
      });
    } else {
      dragStartPositions.current = {};
    }
  }, [nodes, edges]);

  const onNodeDrag = useCallback((event: React.MouseEvent, node: any) => {
    if (node.data?.dragSubtree && dragStartPositions.current[node.id]) {
      const startPos = dragStartPositions.current[node.id];
      const dx = node.position.x - startPos.x;
      const dy = node.position.y - startPos.y;
      
      const updatedNodes = nodes.map(n => {
        if (n.id !== node.id && dragStartPositions.current[n.id]) {
          const startChildPos = dragStartPositions.current[n.id];
          return {
            ...n,
            position: {
              x: startChildPos.x + dx,
              y: startChildPos.y + dy
            }
          };
        }
        return n;
      });
      
      useGraphStore.setState({ nodes: updatedNodes });
    }
  }, [nodes]);

  const { screenToFlowPosition, fitView } = useReactFlow();
  const [prompt, setPrompt] = useState("");
  const [isGlobalGenerating, setIsGlobalGenerating] = useState(false);
  const isGenerating = isGlobalGenerating || Object.values(pendingGenerations).some(Boolean);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [generationError, setGenerationError] = useState<string | null>(null);
  const [isHistoryOpen, setIsHistoryOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [activeTab, setActiveTab] = useState("general");
  const [isMergeConfigOpen, setIsMergeConfigOpen] = useState(false);
  const [mergeInstructions, setMergeInstructions] = useState("");
  const [copied, setCopied] = useState(false);
  const [drawerBranchPrompt, setDrawerBranchPrompt] = useState("");

  // --- MULTI-LLM & AUTH & SYNC STATES ---
  const [provider, setProvider] = useState(() => localStorage.getItem("ai_provider") || "gemini");
  const [model, setModel] = useState(() => localStorage.getItem("ai_model") || "gemini-3.5-flash");
  const [geminiKey, setGeminiKey] = useState(() => localStorage.getItem("api_key_gemini") || "");
  const [openaiKey, setOpenaiKey] = useState(() => localStorage.getItem("api_key_openai") || "");
  const [groqKey, setGroqKey] = useState(() => localStorage.getItem("api_key_groq") || "");

  // Password visibility states
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [showOpenaiKey, setShowOpenaiKey] = useState(false);
  const [showGroqKey, setShowGroqKey] = useState(false);

  // Authentication states
  const [currentUser, setCurrentUser] = useState<any>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [isSignUp, setIsSignUp] = useState(false);

  // Sync state
  const [isAutoSyncEnabled, setIsAutoSyncEnabled] = useState(true);
  const [cloudSyncStatus, setCloudSyncStatus] = useState<"idle" | "syncing" | "success" | "error">("idle");

  // 1. Subscribe to Firebase Auth State
  useEffect(() => {
    if (isPlaceholder) {
      setCurrentUser(null);
      return;
    }
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setCurrentUser(user);
    });
    return unsubscribe;
  }, []);

  // Helper to save graph to cloud
  const saveGraphToCloud = async () => {
    if (isPlaceholder || !auth.currentUser) return;
    setCloudSyncStatus("syncing");
    try {
      const graphDoc = doc(db, "users", auth.currentUser.uid, "graphs", "default");
      const sanitizedNodes = nodes.map(n => ({
        id: n.id,
        type: n.type,
        position: n.position,
        data: {
          prompt: n.data.prompt,
          response: n.data.response,
          category: n.data.category,
          status: n.data.status,
          isRoot: n.data.isRoot,
          isLocked: n.data.isLocked,
          isMinimized: n.data.isMinimized,
          chatId: n.data.chatId,
          branchBehavior: n.data.branchBehavior,
          dragSubtree: n.data.dragSubtree,
        }
      }));

      await setDoc(graphDoc, {
        nodes: sanitizedNodes,
        edges,
        updatedAt: new Date().toISOString()
      });
      setCloudSyncStatus("success");
    } catch (err) {
      console.error("Cloud Sync Error:", err);
      setCloudSyncStatus("error");
    }
  };

  // Helper to load graph from cloud
  const loadGraphFromCloud = async (userId: string) => {
    if (isPlaceholder) return;
    try {
      setCloudSyncStatus("syncing");
      const graphDoc = doc(db, "users", userId, "graphs", "default");
      const docSnap = await getDocFromServer(graphDoc).catch(() => null);
      if (docSnap && docSnap.exists()) {
        const data = docSnap.data();
        if (data && data.nodes && data.edges) {
          useGraphStore.setState({
            nodes: data.nodes,
            edges: data.edges
          });
          setCloudSyncStatus("success");
        }
      } else {
        setCloudSyncStatus("idle");
      }
    } catch (err) {
      console.error("Cloud Load Error:", err);
      setCloudSyncStatus("error");
    }
  };

  // Load cloud graph on login
  useEffect(() => {
    if (currentUser) {
      loadGraphFromCloud(currentUser.uid);
    }
  }, [currentUser]);

  // Offline / Guest Mode local storage persistence
  useEffect(() => {
    if (!currentUser) {
      const saved = localStorage.getItem("guest_graph");
      if (saved) {
        try {
          const { nodes: savedNodes, edges: savedEdges } = JSON.parse(saved);
          if (savedNodes && savedEdges) {
            useGraphStore.setState({ nodes: savedNodes, edges: savedEdges });
          }
        } catch (e) {
          console.error("Error loading guest graph", e);
        }
      }
    }
  }, [currentUser]);

  // Trigger Local and Cloud auto-save on changes
  useEffect(() => {
    if (!currentUser) {
      const graphData = { nodes, edges };
      localStorage.setItem("guest_graph", JSON.stringify(graphData));
    } else if (isAutoSyncEnabled) {
      const t = setTimeout(() => {
        saveGraphToCloud();
      }, 1500);
      return () => clearTimeout(t);
    }
  }, [nodes, edges, currentUser, isAutoSyncEnabled]);

  // Auth form submissions
  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError("");
    if (isPlaceholder) {
      setAuthError("Cloud sync is not configured yet. You can still use Guest Mode — your work saves in this browser.");
      return;
    }
    setAuthLoading(true);
    try {
      if (isSignUp) {
        await createUserWithEmailAndPassword(auth, email, password);
      } else {
        await signInWithEmailAndPassword(auth, email, password);
      }
      setEmail("");
      setPassword("");
    } catch (err: any) {
      setAuthError(err.message || "Authentication failed");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setAuthError("");
    if (isPlaceholder) {
      setAuthError("Cloud sync is not configured yet. You can still use Guest Mode — your work saves in this browser.");
      return;
    }
    setAuthLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err: any) {
      setAuthError(err.message || "Google sign-in failed");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleLogout = async () => {
    setAuthError("");
    try {
      await signOut(auth);
      useGraphStore.setState({ nodes: [], edges: [], hiddenNodes: new Set() });
      const saved = localStorage.getItem("guest_graph");
      if (saved) {
        const { nodes: savedNodes, edges: savedEdges } = JSON.parse(saved);
        if (savedNodes && savedEdges) {
          useGraphStore.setState({ nodes: savedNodes, edges: savedEdges });
        }
      }
    } catch (err: any) {
      setAuthError(err.message || "Logout failed");
    }
  };

  const handleCopy = useCallback((text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }, []);

  // Filter out collapsed nodes, AND filter out nodes whose owner chat is minimized
  const visibleNodes = nodes.filter(n => {
    if (hiddenNodes.has(n.id)) return false;
    const chatId = n.data.chatId;
    if (chatId) {
      const rootNode = nodes.find(rn => rn.id === chatId && rn.data.isRoot);
      if (rootNode && rootNode.data.isMinimized === true) {
        return false;
      }
    }
    return true;
  });

  const visibleEdges = edges.filter(e => {
    if (hiddenNodes.has(e.source) || hiddenNodes.has(e.target)) return false;
    const srcNode = nodes.find(n => n.id === e.source);
    const dstNode = nodes.find(n => n.id === e.target);
    if (srcNode && srcNode.data.chatId) {
      const rootNode = nodes.find(rn => rn.id === srcNode.data.chatId && rn.data.isRoot);
      if (rootNode && rootNode.data.isMinimized === true) return false;
    }
    if (dstNode && dstNode.data.chatId) {
      const rootNode = nodes.find(rn => rn.id === dstNode.data.chatId && rn.data.isRoot);
      if (rootNode && rootNode.data.isMinimized === true) return false;
    }
    return true;
  });

  // Center/Fly view onto a specific chat root or its visible branch tree bounds
  const fitToChat = useCallback((chatId: string) => {
    const rootNode = nodes.find(n => n.id === chatId && n.data.isRoot);
    if (rootNode) {
      const chatBranchNodes = nodes.filter(n => n.data.chatId === chatId && n.data.isMinimized !== true && !hiddenNodes.has(n.id));
      if (chatBranchNodes.length > 0) {
        fitView({ nodes: chatBranchNodes, duration: 800 });
      } else {
        fitView({ nodes: [rootNode], duration: 800 });
      }
    }
  }, [nodes, hiddenNodes, fitView]);

  // Toggle chat archiving/minimization
  const toggleChatVisibility = useCallback((chatId: string) => {
    const rootNode = nodes.find(n => n.id === chatId && n.data.isRoot);
    if (!rootNode) return;
    const isCurrentlyMinimized = !!rootNode.data.isMinimized;

    let updatedNodes = [...nodes];

    // If we are restoring this chat, let's minimize other visible unlocked chats to declutter
    updatedNodes = updatedNodes.map(n => {
      if (isCurrentlyMinimized && n.data.isRoot && n.id !== chatId && n.data.isMinimized !== true && n.data.isLocked !== true) {
        return {
          ...n,
          data: { ...n.data, isMinimized: true }
        };
      }
      if (n.id === chatId) {
        return {
          ...n,
          data: { ...n.data, isMinimized: !isCurrentlyMinimized }
        };
      }
      return n;
    });

    // Make sure the restored tree is positioned in a non-overlapping region relative to existing visible trees
    if (isCurrentlyMinimized) {
      const otherVisibleNodes = updatedNodes.filter(n => {
        if (hiddenNodes.has(n.id)) return false;
        const cid = n.data.chatId;
        if (cid === chatId) return false;
        if (cid) {
          const rNode = updatedNodes.find(rn => rn.id === cid && rn.data.isRoot);
          if (rNode && rNode.data.isMinimized === true) {
            return false;
          }
        }
        return true;
      });

      if (otherVisibleNodes.length > 0) {
        let maxRightEdge = -Infinity;
        otherVisibleNodes.forEach(n => {
          maxRightEdge = Math.max(maxRightEdge, n.position.x + 420);
        });

        const restoringTreeNodes = updatedNodes.filter(n => n.data.chatId === chatId);
        let minLeftX = Infinity;
        restoringTreeNodes.forEach(n => {
          minLeftX = Math.min(minLeftX, n.position.x);
        });

        if (maxRightEdge !== -Infinity && minLeftX !== Infinity) {
          const buffer = 250;
          const targetLeftX = maxRightEdge + buffer;
          const shiftX = targetLeftX - minLeftX;

          if (shiftX > 0) {
            updatedNodes = updatedNodes.map(n => {
              if (n.data.chatId === chatId) {
                return {
                  ...n,
                  position: {
                    ...n.position,
                    x: n.position.x + shiftX
                  }
                };
              }
              return n;
            });
          }
        }
      }
    }

    useGraphStore.setState({ nodes: updatedNodes });

    if (isCurrentlyMinimized) {
      setTimeout(() => {
        fitToChat(chatId);
      }, 100);
    }
  }, [nodes, hiddenNodes, fitToChat]);

  // Toggle chat pinning/locking state
  const toggleChatPin = useCallback((chatId: string) => {
    const updatedNodes = nodes.map(n => {
      if (n.id === chatId) {
        return {
          ...n,
          data: { ...n.data, isLocked: !n.data.isLocked }
        };
      }
      return n;
    });
    useGraphStore.setState({ nodes: updatedNodes });
  }, [nodes]);

  // Delete chat tree completely
  const deleteChatTree = useCallback((chatId: string) => {
    const updatedNodes = nodes.filter(n => n.id !== chatId && n.data.chatId !== chatId);
    const updatedEdges = edges.filter(e => {
      const srcNode = nodes.find(n => n.id === e.source);
      return srcNode && srcNode.id !== chatId && srcNode.data.chatId !== chatId;
    });
    useGraphStore.setState({ nodes: updatedNodes, edges: updatedEdges });
  }, [nodes, edges]);

  const handleInitMap = useCallback(async () => {
    if (!prompt.trim()) return;
    setIsGlobalGenerating(true);
    setGenerationError(null);

    // 1. Minimize all existing unlocked visible chats
    const updatedNodes = nodes.map(n => {
      if (n.data.isRoot && n.data.isMinimized !== true && n.data.isLocked !== true) {
        return {
          ...n,
          data: {
            ...n.data,
            isMinimized: true
          }
        };
      }
      return n;
    });

    try {
      const result = await initMap(prompt);
      
      const rootId = uuidv4();

      // Compute horizontal width/offset boundaries for remaining visible roots
      const remainingVisibleRoots = updatedNodes.filter(n => n.data.isRoot && n.data.isMinimized !== true);
      let maxRightEdge = 0;
      remainingVisibleRoots.forEach(r => {
        const treeNodes = updatedNodes.filter(n => n.data.chatId === r.id);
        const rightmost = treeNodes.reduce((max, node) => Math.max(max, node.position.x + 420), r.position.x + 420);
        maxRightEdge = Math.max(maxRightEdge, rightmost);
      });

      const newPositionX = remainingVisibleRoots.length > 0 ? maxRightEdge + 300 : 0;

      const rootNode = {
        id: rootId,
        type: "custom",
        position: { x: newPositionX, y: 0 },
        data: {
          prompt: prompt,
          response: result.response,
          category: "Root" as const,
          status: "Approved" as const,
          isRoot: true,
          isLocked: false,
          isMinimized: false,
          chatId: rootId,
        },
      };

      useGraphStore.setState({ nodes: [...updatedNodes, rootNode] });
      setPrompt("");

      // Smoothly zoom fit on the fresh map
      setTimeout(() => {
        fitToChat(rootId);
      }, 100);
    } catch (error: any) {
      console.error("Failed to init map:", error);
      setGenerationError(error?.message || "An error occurred during map initialization.");
    } finally {
      setIsGlobalGenerating(false);
    }
  }, [prompt, nodes, fitToChat]);

  const handleBranch = useCallback(async (nodeId: string, deepDivePrompt: string) => {
    const parentNode = nodes.find((n) => n.id === nodeId);
    if (!parentNode) return;

    setPendingGeneration(nodeId, true);
    setGenerationError(null);
    try {
      const result = await branchContext(parentNode.data.prompt, parentNode.data.response, deepDivePrompt);
      
      // Calculate position for the new single node
      const childrenCount = edges.filter(e => e.source === nodeId).length;
      const newNodeId = uuidv4();
      const newNode = {
        id: newNodeId,
        type: "custom",
        position: { 
          x: parentNode.position.x + (childrenCount - 1) * 660, 
          y: parentNode.position.y + 560 
        },
        data: {
          prompt: deepDivePrompt,
          response: result.response,
          category: "General" as const,
          status: "Generated" as const,
          chatId: parentNode.data.chatId || parentNode.id, // Group with parent tree
        },
      };

      const newEdge = {
        id: uuidv4(),
        source: nodeId,
        target: newNodeId,
        animated: true,
      };

      addNodes([newNode]);
      addEdges([newEdge]);

      if (autoFocusNewNode) {
        setTimeout(() => {
          fitView({ nodes: [newNode], duration: 800 });
        }, 150);
      }
    } catch (error: any) {
      console.error("Failed to branch:", error);
      setGenerationError(error?.message || "An error occurred during branch deep dive.");
    } finally {
      setPendingGeneration(nodeId, false);
    }
  }, [nodes, edges, addNodes, addEdges, setPendingGeneration, autoFocusNewNode, fitView]);

  const handleMerge = useCallback(async () => {
    const selectedNodes = nodes.filter(n => n.selected);
    if (selectedNodes.length < 2) return;

    setIsGlobalGenerating(true);
    setIsMergeConfigOpen(false);
    setGenerationError(null);
    try {
      const nodeData = selectedNodes.map(n => ({
        prompt: n.data.prompt,
        response: n.data.response
      }));

      const result = await mergeContexts(nodeData, mergeInstructions);
      setMergeInstructions("");

      // Calculate average position
      const avgX = selectedNodes.reduce((acc, n) => acc + n.position.x, 0) / selectedNodes.length;
      const avgY = selectedNodes.reduce((acc, n) => acc + n.position.y, 0) / selectedNodes.length;

      const newNodeId = uuidv4();
      const newNode = {
        id: newNodeId,
        type: "custom",
        position: { x: avgX, y: avgY + 560 },
        data: {
          prompt: "Synthesized Merge",
          response: result.response,
          category: "Merged" as const,
          status: "Generated" as const,
          chatId: selectedNodes[0]?.data.chatId || selectedNodes[0]?.id, // Group under first owner tree
        },
      };

      const newEdges = selectedNodes.map(n => ({
        id: uuidv4(),
        source: n.id,
        target: newNodeId,
        animated: true,
        style: { stroke: "#f97316", strokeWidth: 2 }
      }));

      addNodes([newNode]);
      addEdges(newEdges);

      if (autoFocusNewNode) {
        setTimeout(() => {
          fitView({ nodes: [newNode], duration: 800 });
        }, 150);
      }
    } catch (error: any) {
      console.error("Failed to merge:", error);
      setGenerationError(error?.message || "An error occurred during synthesis merge.");
    } finally {
      setIsGlobalGenerating(false);
    }
  }, [nodes, addNodes, addEdges, mergeInstructions, autoFocusNewNode, fitView]);

  useEffect(() => {
    setOnBranch(handleBranch);
  }, [setOnBranch, handleBranch]);

  const selectedNode = nodes.find((n) => n.id === selectedNodeId);
  const selectedNodesCount = nodes.filter(n => n.selected).length;

  return (
    <div className="w-full h-screen bg-[#fcfcfc] text-zinc-900 overflow-hidden relative">
      <ReactFlow
        nodes={visibleNodes}
        edges={visibleEdges}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onConnect={onConnect}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        nodeTypes={nodeTypes}
        onNodeClick={(_, node) => {
          if (!isSelectionMode) {
            setSelectedNodeId(node.id);
          }
        }}
        onPaneClick={() => setSelectedNodeId(null)}
        fitView
        minZoom={0.02}
        maxZoom={3}
        selectionOnDrag={isSelectionMode}
        panOnDrag={!isSelectionMode}
        selectionMode={isSelectionMode ? SelectionMode.Full : SelectionMode.Partial}
      >
        <Background 
          variant={BackgroundVariant.Dots} 
          color="#000000" 
          gap={24} 
          size={1} 
          className="opacity-[0.05]" 
        />
        <Controls />
        
        <Panel position="top-left" className="flex flex-col gap-2 m-4">
          <div className="bg-white/80 backdrop-blur-md p-4 rounded-2xl border border-zinc-200 shadow-sm">
            <h1 className="text-xl font-bold text-zinc-900">
              Gemini Context-Maps
            </h1>
            <p className="text-[10px] uppercase tracking-[0.2em] opacity-40 font-bold mt-1 text-black">
              Graph-of-Thought Engine v1.0
            </p>
          </div>

          <div className="flex gap-2">
            <button
              onClick={() => setIsHistoryOpen(!isHistoryOpen)}
              className={cn(
                "p-3 rounded-xl backdrop-blur-md border border-zinc-200 transition-all shadow-sm cursor-pointer",
                isHistoryOpen ? "bg-zinc-900 text-white" : "bg-white/80 text-zinc-600 hover:bg-zinc-50"
              )}
              title="Chat History"
            >
              <History size={20} />
            </button>

            <button
              onClick={() => setIsSettingsOpen(!isSettingsOpen)}
              className={cn(
                "p-3 rounded-xl backdrop-blur-md border transition-all shadow-sm cursor-pointer",
                isSettingsOpen ? "bg-zinc-900 text-white border-zinc-900" : "bg-white/80 text-zinc-600 hover:bg-zinc-50 border-zinc-200"
              )}
              title="Global Preferences & Settings"
            >
              <Settings2 size={20} />
            </button>
            
            <div className="flex bg-white/80 backdrop-blur-md p-1 rounded-xl border border-zinc-200 w-fit shadow-sm">
              <button
                onClick={() => setSelectionMode(false)}
                className={cn(
                  "p-2 rounded-lg transition-all flex items-center gap-2 text-xs font-bold",
                  !isSelectionMode ? "bg-zinc-900 text-white shadow-sm" : "text-zinc-500 hover:text-zinc-900"
                )}
                title="Pan Mode (Drag to move canvas)"
              >
                <Hand size={14} />
                Pan
              </button>
              <button
                onClick={() => setSelectionMode(true)}
                className={cn(
                  "p-2 rounded-lg transition-all flex items-center gap-2 text-xs font-bold",
                  isSelectionMode ? "bg-blue-600 text-white shadow-sm" : "text-zinc-500 hover:text-zinc-900"
                )}
                title="Selection Mode (Select multiple nodes via checkboxes)"
              >
                <MousePointer2 size={14} />
                Select
              </button>
            </div>
          </div>
          
          {isHistoryOpen && (
            <div className="bg-white/95 backdrop-blur-xl p-3 rounded-2xl border border-zinc-200 w-80 max-h-[480px] overflow-y-auto animate-in fade-in slide-in-from-left-4 duration-300 shadow-xl mt-2 flex flex-col gap-2">
              <div className="px-2 py-1.5 border-b border-zinc-100 flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-widest opacity-40 text-black">Workspace Chats ({nodes.filter(n => n.data.isRoot).length})</span>
              </div>
              {nodes.filter(n => n.data.isRoot).length === 0 ? (
                <div className="p-6 text-center">
                  <p className="text-xs opacity-40 italic text-black">No chats generated yet</p>
                  <p className="text-[10px] opacity-30 mt-1">Submit a prompt below to create your first map.</p>
                </div>
              ) : (
                <div className="space-y-1.5 overflow-y-auto max-h-[380px] pr-0.5 custom-scrollbar">
                  {nodes.filter(n => n.data.isRoot).map((rootNode) => {
                    const isMinimized = !!rootNode.data.isMinimized;
                    const isLocked = !!rootNode.data.isLocked;
                    const title = rootNode.data.prompt;

                    return (
                      <div
                        key={rootNode.id}
                        className={cn(
                          "flex items-center justify-between p-2 rounded-xl border transition-all text-left",
                          isMinimized 
                            ? "bg-zinc-50/50 border-zinc-100 hover:bg-zinc-50" 
                            : "bg-white border-blue-100 hover:border-blue-200 shadow-sm"
                        )}
                      >
                        {/* Title and Nav click */}
                        <button
                          onClick={() => {
                            if (isMinimized) {
                              toggleChatVisibility(rootNode.id);
                            } else {
                              fitToChat(rootNode.id);
                            }
                          }}
                          className="flex-1 flex items-start gap-2 max-w-[170px] text-left cursor-pointer"
                        >
                          <div className={cn(
                            "p-1.5 rounded-lg shrink-0 mt-0.5",
                            isMinimized ? "bg-zinc-100 text-zinc-400" : "bg-blue-50 text-blue-600"
                          )}>
                            <MessageSquare size={12} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-zinc-800 truncate leading-tight">
                              {title}
                            </p>
                            <p className="text-[8px] opacity-40 font-bold uppercase tracking-wider">
                              {isMinimized ? "Archived" : isLocked ? "Pinned" : "On Canvas"}
                            </p>
                          </div>
                        </button>

                        {/* Quick Control Actions */}
                        <div className="flex items-center gap-1 shrink-0">
                          {/* Centering Compass (only if on canvas) */}
                          {!isMinimized && (
                            <button
                              onClick={() => fitToChat(rootNode.id)}
                              className="p-1 rounded-md text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100 transition-colors cursor-pointer"
                              title="Fly & Zoom to Chat"
                            >
                              <Compass size={13} />
                            </button>
                          )}

                          {/* Lock/Pin */}
                          <button
                            onClick={() => toggleChatPin(rootNode.id)}
                            className={cn(
                              "p-1 rounded-md transition-colors cursor-pointer",
                              isLocked 
                                ? "text-amber-500 hover:bg-amber-50" 
                                : "text-zinc-400 hover:text-zinc-600 hover:bg-zinc-100"
                            )}
                            title={isLocked ? "Unpin from Board" : "Pin to Board"}
                          >
                            {isLocked ? <Lock size={13} strokeWidth={2.5} /> : <Unlock size={13} />}
                          </button>

                          {/* Eye/Toggle Archive */}
                          <button
                            onClick={() => toggleChatVisibility(rootNode.id)}
                            className={cn(
                              "p-1 rounded-md transition-colors cursor-pointer",
                              isMinimized 
                                ? "text-zinc-400 hover:text-zinc-800 hover:bg-zinc-100" 
                                : "text-emerald-500 hover:text-emerald-50 text-emerald-600"
                            )}
                            title={isMinimized ? "Restore to Board" : "Minimize to Archive"}
                          >
                            {isMinimized ? <EyeOff size={13} /> : <Eye size={13} />}
                          </button>

                          {/* Trash Delete */}
                          <button
                            onClick={() => deleteChatTree(rootNode.id)}
                            className="p-1 rounded-md text-rose-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Delete Chat Permanently"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          
          {isSelectionMode && (
            <div className="bg-blue-50 border border-blue-100 p-2 rounded-lg animate-in fade-in slide-in-from-left-2 mt-2">
              <p className="text-[10px] text-blue-600 font-semibold">
                Click the checkboxes on nodes to select them for merging.
              </p>
            </div>
          )}
        </Panel>

        {selectedNodesCount > 1 && (
          <Panel position="top-center" className="m-4 flex flex-col items-center gap-2">
            <div className="flex bg-white backdrop-blur-md p-1 rounded-2xl border border-zinc-200 shadow-2xl">
              <button
                onClick={() => setIsMergeConfigOpen(true)}
                className="flex items-center gap-2 text-zinc-500 hover:text-zinc-900 px-4 py-3 rounded-xl text-sm font-bold transition-all"
              >
                <Settings2 size={18} />
                Guidelines
              </button>
              <div className="w-[1px] bg-zinc-100 my-2" />
              <button
                onClick={handleMerge}
                disabled={isGenerating}
                className="flex items-center gap-2 bg-blue-600 text-white px-6 py-3 rounded-xl text-sm font-bold hover:bg-blue-700 transition-all disabled:opacity-50 shadow-sm"
              >
                {isGenerating ? <Loader2 className="animate-spin" size={18} /> : <GitMerge size={18} />}
                Merge {selectedNodesCount} Contexts
              </button>
            </div>
          </Panel>
        )}

        <Panel position="bottom-center" className="w-full max-w-2xl px-4 pb-8 flex flex-col gap-3">
          {generationError && (
            <div className="bg-rose-50 border border-rose-200 p-4 rounded-2xl flex gap-3 shadow-2xl text-rose-900 text-xs leading-relaxed animate-in fade-in slide-in-from-bottom-2 duration-200">
              <span className="text-sm shrink-0">⚠️</span>
              <div className="flex-1 space-y-2">
                <p className="font-extrabold">AI Generation Error</p>
                <p className="text-[11px] text-rose-700 leading-relaxed font-medium">{generationError}</p>
                <div className="flex gap-2">
                  <button
                    onClick={() => {
                      setActiveTab("llm");
                      setIsSettingsOpen(true);
                    }}
                    className="px-3.5 py-1.5 bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold text-[10px] transition-colors cursor-pointer shadow-sm"
                  >
                    Configure Custom API Key
                  </button>
                  <button
                    onClick={() => setGenerationError(null)}
                    className="px-3.5 py-1.5 border border-rose-200 hover:bg-rose-100 text-rose-750 bg-white rounded-xl font-bold text-[10px] transition-colors cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="bg-white p-2 rounded-2xl border border-zinc-200 shadow-2xl flex items-center gap-2 w-full">
            <input
              type="text"
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleInitMap()}
              placeholder="Design a sustainable supply chain..."
              disabled={isGenerating}
              className="flex-1 bg-transparent border-none outline-none px-4 py-2 text-sm placeholder:opacity-30 disabled:opacity-20 text-zinc-900"
            />
            <button
              onClick={handleInitMap}
              disabled={isGenerating || !prompt.trim()}
              className="bg-zinc-900 text-white px-4 py-2 rounded-xl text-sm font-bold hover:bg-zinc-800 transition-colors disabled:opacity-50 flex items-center gap-2"
            >
              {isGenerating ? <Loader2 className="animate-spin" size={16} /> : <Zap size={16} />}
              Generate Map
            </button>
          </div>
        </Panel>
      </ReactFlow>

      {/* Merge Instructions Modal */}
      {isMergeConfigOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/5 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white border border-zinc-200 w-full max-w-lg rounded-3xl p-8 shadow-2xl space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-3 bg-blue-50 rounded-2xl text-blue-600">
                  <Settings2 size={24} />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-zinc-900">Merge Guidelines</h3>
                  <p className="text-xs opacity-40 text-black">Describe how Gemini should synthesize these contexts</p>
                </div>
              </div>
              <button onClick={() => setIsMergeConfigOpen(false)} className="p-2 hover:bg-zinc-100 rounded-full transition-colors">
                <X size={20} />
              </button>
            </div>

            <textarea
              value={mergeInstructions}
              onChange={(e) => setMergeInstructions(e.target.value)}
              placeholder="Example: Synthesize these two views while prioritizing technical constraints and removing redundant financial data..."
              className="w-full h-40 bg-zinc-50 border border-zinc-200 rounded-2xl p-4 text-sm focus:outline-none focus:ring-1 focus:ring-blue-500/50 transition-all resize-none text-zinc-900"
            />

            <div className="flex gap-3 pt-2">
              <button 
                onClick={() => setIsMergeConfigOpen(false)}
                className="flex-1 px-6 py-3 rounded-xl border border-zinc-200 text-sm font-bold hover:bg-zinc-50 transition-all text-zinc-600"
              >
                Cancel
              </button>
              <button 
                onClick={handleMerge}
                disabled={isGenerating}
                className="flex-3 px-6 py-3 rounded-xl bg-blue-600 text-white text-sm font-bold hover:bg-blue-700 transition-all flex items-center justify-center gap-2"
              >
                {isGenerating ? <Loader2 className="animate-spin" size={18} /> : <GitMerge size={18} />}
                Confirm Merge
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Large Node Viewer */}
      <Drawer.Root open={!!selectedNodeId} onOpenChange={(open) => !open && setSelectedNodeId(null)}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/10 backdrop-blur-sm z-[60]" />
          <Drawer.Content className="fixed inset-0 md:inset-4 bg-white border border-zinc-200 flex flex-col md:rounded-[32px] overflow-hidden z-[70] shadow-2xl focus:outline-none">
            {selectedNode && (
              <div className="flex flex-col h-full text-zinc-900">
                {/* Title for accessibility, hidden visually if needed, but here we use it for the header */}
                <div className="sr-only">
                  <Drawer.Title>Node Details: {selectedNode.data.prompt}</Drawer.Title>
                  <Drawer.Description>Detailed view of the AI response and context for this node.</Drawer.Description>
                </div>
                {/* Header */}
                <div className="px-8 py-6 border-b border-zinc-100 flex items-center justify-between bg-zinc-50/50">
                  <div className="flex items-center gap-6">
                    <button 
                      onClick={() => setSelectedNodeId(null)}
                      className="p-3 rounded-full hover:bg-zinc-100 transition-all border border-zinc-200 text-zinc-600 cursor-pointer"
                    >
                      <ArrowLeft size={24} />
                    </button>
                    <div>
                      <div className="flex items-center gap-3 mb-1">
                        <span className="text-[10px] font-bold uppercase tracking-[0.2em] px-2 py-1 rounded bg-blue-50 text-blue-600 border border-blue-100 select-none">
                          {selectedNode.data.category}
                        </span>
                        <div className="w-1 h-1 rounded-full bg-zinc-200 select-none" />
                        <span className="text-[10px] font-bold uppercase tracking-[0.2em] opacity-40 text-black select-none">
                          ID: {selectedNode.id.split('-')[0]}
                        </span>
                      </div>
                      <h2 className="text-xl font-bold text-zinc-800 line-clamp-1 select-text cursor-text">{selectedNode.data.prompt}</h2>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 select-none">
                    <button
                      onClick={() => handleCopy(selectedNode.data.response)}
                      className={cn(
                        "p-3 rounded-2xl border transition-all flex items-center gap-3 shadow-sm cursor-pointer",
                        copied ? "bg-emerald-50 border-emerald-200 text-emerald-600" : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                      )}
                      title="Copy response body to Clipboard"
                    >
                      {copied ? <Check size={20} className="text-emerald-500" /> : <Copy size={20} />}
                      <span className="text-sm font-bold">{copied ? "Copied!" : "Copy Text"}</span>
                    </button>

                    <button
                      onClick={() => approveNode(selectedNode.id)}
                      className={cn(
                        "p-3 rounded-2xl border transition-all flex items-center gap-3 shadow-sm cursor-pointer",
                        selectedNode.data.status === "Approved" ? "bg-emerald-500 text-white border-emerald-400" : "bg-white border-zinc-200 text-zinc-600 hover:bg-zinc-50"
                      )}
                    >
                      <Check size={20} />
                      <span className="text-sm font-bold">Approve</span>
                    </button>
                    <button 
                      onClick={() => setSelectedNodeId(null)}
                      className="p-3 rounded-2xl bg-white border border-zinc-200 hover:bg-zinc-50 transition-all text-zinc-600 shadow-sm cursor-pointer"
                    >
                      <X size={20} />
                    </button>
                  </div>
                </div>

                {/* Content Split */}
                <div className="flex-1 overflow-hidden flex flex-col md:flex-row">
                  {/* Prompt sidebar (Optional, but good for context) */}
                  <div className="w-full md:w-80 border-r border-zinc-100 p-8 bg-zinc-50/30 overflow-y-auto hidden md:block select-text cursor-text">
                    <h4 className="text-[10px] font-bold uppercase tracking-widest opacity-30 mb-4 text-black select-none">Original Prompt</h4>
                    <p className="text-sm text-zinc-600 leading-relaxed italic">
                      "{selectedNode.data.prompt}"
                    </p>
                    
                    <div className="mt-12 space-y-6 select-none animate-in fade-in duration-300">
                      <div>
                        <h4 className="text-[10px] font-bold uppercase tracking-widest opacity-30 mb-2 text-black">Node Status</h4>
                        <div className="flex items-center gap-2">
                          <div className={cn("w-2 h-2 rounded-full", 
                            selectedNode.data.status === "Approved" ? "bg-emerald-500" : 
                            selectedNode.data.status === "Generated" ? "bg-blue-500" : "bg-red-500"
                          )} />
                          <span className="text-sm font-medium text-zinc-700">{selectedNode.data.status}</span>
                        </div>
                      </div>
                      
                      <div>
                        <h4 className="text-[10px] font-bold uppercase tracking-widest opacity-30 mb-2 text-black">Child Branches</h4>
                        <div className="text-2xl font-bold font-mono text-zinc-800">
                          {edges.filter(e => e.source === selectedNode.id).length}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Main Response Area */}
                  <div className="flex-1 p-8 md:p-12 overflow-y-auto bg-white custom-scrollbar select-text cursor-text">
                    <div className="max-w-4xl mx-auto space-y-8 animate-in fade-in duration-300">
                       <div className="prose prose-zinc max-w-none">
                        <h4 className="text-[10px] font-bold uppercase tracking-widest opacity-30 mb-6 flex items-center gap-3 text-black select-none">
                          <div className="w-8 h-[1px] bg-zinc-200" />
                          Structured Workspace
                        </h4>
                        <div className="markdown-body text-lg leading-relaxed text-zinc-800">
                          <Markdown>
                            {selectedNode.data.response}
                          </Markdown>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Footer Actions - Enabled for all nodes including root */}
                <div className="p-6 border-t border-zinc-100 bg-zinc-50/50">
                  <div className="max-w-3xl mx-auto flex items-center gap-4">
                    <div className={cn(
                      "flex-1 bg-white rounded-2xl border border-zinc-200 flex items-center pr-2 group transition-all shadow-sm",
                      isGenerating || pendingGenerations[selectedNode.id] ? "opacity-60 pointer-events-none" : "focus-within:border-blue-500/50"
                    )}>
                      <input 
                        type="text" 
                        value={drawerBranchPrompt}
                        disabled={isGenerating || pendingGenerations[selectedNode.id]}
                        onChange={(e) => setDrawerBranchPrompt(e.target.value)}
                        placeholder={isGenerating || pendingGenerations[selectedNode.id] ? "Generating branch... Please wait..." : "Continue the conversation from this point..."}
                        className="flex-1 bg-transparent border-none outline-none px-6 py-4 text-sm text-zinc-900"
                        onKeyDown={(e) => {
                          if (e.key === "Enter" && drawerBranchPrompt.trim()) {
                            handleBranch(selectedNode.id, drawerBranchPrompt);
                            setDrawerBranchPrompt("");
                            setSelectedNodeId(null);
                          }
                        }}
                      />
                      <button 
                        onClick={() => {
                          if (drawerBranchPrompt.trim()) {
                            handleBranch(selectedNode.id, drawerBranchPrompt);
                            setDrawerBranchPrompt("");
                            setSelectedNodeId(null);
                          }
                        }}
                        disabled={isGenerating || pendingGenerations[selectedNode.id] || !drawerBranchPrompt.trim()}
                        className={cn(
                          "p-3 rounded-xl transition-all font-bold text-xs flex items-center gap-2 cursor-pointer shadow-sm",
                          drawerBranchPrompt.trim() && !(isGenerating || pendingGenerations[selectedNode.id])
                            ? "bg-zinc-900 text-white hover:bg-zinc-800"
                            : "bg-zinc-100 text-zinc-400 cursor-not-allowed"
                        )}
                      >
                        {isGenerating || pendingGenerations[selectedNode.id] ? <Loader2 className="animate-spin" size={16} /> : <ChevronRight size={16} />}
                        Explore
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Global Preferences & Settings Modal */}
      {isSettingsOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="bg-white border border-zinc-200 w-full max-w-2xl rounded-3xl overflow-hidden shadow-2xl flex flex-col h-[600px] animate-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="p-6 border-b border-zinc-150 bg-zinc-50 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2.5 bg-zinc-900 text-white rounded-xl animate-pulse">
                  <Settings2 size={20} />
                </div>
                <div>
                  <h3 className="text-lg font-bold text-zinc-900">Application Preferences</h3>
                  <p className="text-xs text-zinc-400">Configure Graph-of-Thought engines, API keys, and cloud databases</p>
                </div>
              </div>
              <button 
                onClick={() => setIsSettingsOpen(false)} 
                className="p-2 hover:bg-zinc-200 rounded-full transition-colors text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Inner Tabs Layout */}
            <div className="flex-1 overflow-hidden flex">
              {/* Sidebar Tabs */}
              <div className="w-52 bg-zinc-50/50 border-r border-zinc-150 p-4 flex flex-col gap-1 select-none justify-between">
                <div className="flex flex-col gap-1">
                  <button
                    onClick={() => setActiveTab("general")}
                    className={cn(
                      "w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer",
                      activeTab === "general" ? "bg-zinc-900 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100"
                    )}
                  >
                    General & Queue
                  </button>
                  <button
                    onClick={() => setActiveTab("llm")}
                    className={cn(
                      "w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-between cursor-pointer",
                      activeTab === "llm" ? "bg-zinc-900 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100"
                    )}
                  >
                    <span>LLM Engine Config</span>
                    <span className="text-[9px] bg-indigo-50 text-indigo-700 border border-indigo-200 font-extrabold px-1.5 py-0.5 rounded uppercase tracking-wider scale-90">Multi-LLM</span>
                  </button>
                  <button
                    onClick={() => setActiveTab("auth")}
                    className={cn(
                      "w-full text-left px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center justify-between cursor-pointer",
                      activeTab === "auth" ? "bg-zinc-900 text-white shadow-sm" : "text-zinc-600 hover:bg-zinc-100"
                    )}
                  >
                    <span>Cloud Sync & Auth</span>
                    {currentUser ? (
                      <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                    ) : (
                      <span className="text-[9px] bg-zinc-200 text-zinc-650 font-extrabold px-1.5 py-0.5 rounded uppercase scale-90">Guest</span>
                    )}
                  </button>
                </div>

                {/* Cloud sync indicator at bottom of sidebar */}
                {currentUser && (
                  <div className="p-3 bg-zinc-100/70 border border-zinc-200 rounded-2xl flex flex-col gap-1">
                    <span className="text-[9px] font-bold text-zinc-400 uppercase tracking-wider">Storage Sync</span>
                    <div className="flex items-center gap-1.5 text-[10px] font-bold text-zinc-700">
                      {cloudSyncStatus === "syncing" && (
                        <>
                          <Loader2 className="animate-spin text-indigo-500" size={12} />
                          <span>Syncing to Cloud...</span>
                        </>
                      )}
                      {cloudSyncStatus === "success" && (
                        <>
                          <Check className="text-emerald-500" size={12} />
                          <span className="text-emerald-600">Sync Completed</span>
                        </>
                      )}
                      {cloudSyncStatus === "error" && (
                        <>
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                          <span className="text-rose-600">Sync Issue</span>
                        </>
                      )}
                      {cloudSyncStatus === "idle" && (
                        <>
                          <div className="w-1.5 h-1.5 rounded-full bg-zinc-400" />
                          <span>Workspace Saved</span>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Main Tab Content */}
              <div className="flex-1 p-6 overflow-y-auto">
                {activeTab === "general" && (
                  <div className="space-y-6">
                    <div>
                      <h4 className="text-sm font-bold text-zinc-800 mb-2">Prompt Submission Behavior</h4>
                      <div className="space-y-3">
                        <div className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-zinc-150 bg-zinc-50/30">
                          <div className="flex-1">
                            <p className="text-xs font-bold text-zinc-900">Allow Concurrent Node Branching</p>
                            <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                              If enabled (Default), you can typing and pushing multiple new branch ideas simultaneously directly from the canvas. If disabled (Strict linear behavior), seeding prompts on a node will lock further submissions on that node and display a graceful loader until the child context returns.
                            </p>
                          </div>
                          <button
                            onClick={() => setAllowConcurrentBranching(!allowConcurrentBranching)}
                            className={cn(
                              "w-12 h-6 p-1 rounded-full transition-all cursor-pointer relative flex items-center",
                              allowConcurrentBranching ? "bg-zinc-900 justify-end" : "bg-zinc-200 justify-start"
                            )}
                            title="Click to toggle prompt submission setting"
                          >
                            <div className="w-4 h-4 rounded-full bg-white shadow-sm transition-all" />
                          </button>
                        </div>

                        <div className="flex items-start justify-between gap-4 p-4 rounded-2xl border border-zinc-150 bg-zinc-50/30">
                          <div className="flex-1">
                            <p className="text-xs font-bold text-zinc-900">Auto-Focus on New Branch</p>
                            <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                              If enabled (Default), the canvas viewport will automatically center and zoom on newly created branch or synthesis nodes as soon as they complete generation.
                            </p>
                          </div>
                          <button
                            onClick={() => setAutoFocusNewNode(!autoFocusNewNode)}
                            className={cn(
                              "w-12 h-6 p-1 rounded-full transition-all cursor-pointer relative flex items-center",
                              autoFocusNewNode ? "bg-zinc-900 justify-end" : "bg-zinc-200 justify-start"
                            )}
                            title="Click to toggle auto focus setting"
                          >
                            <div className="w-4 h-4 rounded-full bg-white shadow-sm transition-all" />
                          </button>
                        </div>
                      </div>
                    </div>

                    <div>
                      <h4 className="text-sm font-bold text-zinc-800 mb-2">Offline Storage Actions</h4>
                      <div className="space-y-3 p-4 rounded-2xl border border-zinc-150 bg-zinc-50/30">
                        <p className="text-[11px] text-zinc-550 leading-relaxed">
                          Clear or manage cached offline work. If you are signed in, your changes sync to the cloud and overwrite local guest workspaces.
                        </p>
                        <div className="flex gap-2">
                          <button
                            onClick={() => {
                              if (confirm("Are you sure you want to clear your current graph workspace? This cannot be undone.")) {
                                resetGraph();
                                localStorage.removeItem("guest_graph");
                              }
                            }}
                            className="px-4 py-2 border border-rose-200 hover:bg-rose-50 text-rose-600 rounded-xl font-bold text-xs cursor-pointer transition-colors"
                          >
                            Reset Canvas Workspace
                          </button>
                        </div>
                      </div>
                    </div>

                    <div>
                      <h4 className="text-sm font-bold text-zinc-800 mb-2">Global Canvas Presets</h4>
                      <p className="text-xs text-zinc-400 leading-relaxed p-4 rounded-2xl border border-dashed border-zinc-200">
                        Defaulting to the responsive <strong>Inter UI</strong> typography paired with <strong>JetBrains Mono</strong> for clean token and node state visualization logs. Behavior overrides can be specified on each tree's Root node.
                      </p>
                    </div>
                  </div>
                )}

                {activeTab === "llm" && (
                  <div className="space-y-6 animate-in fade-in duration-150">
                    <div>
                      <h4 className="text-sm font-bold text-zinc-800">Model Engine Configuration</h4>
                      <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                        Toggle between Google's default system key or your own premium provider keys. Keys are only proxied server-side and never saved publicly.
                      </p>
                    </div>

                    {/* Provider Select Cards */}
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => {
                          setProvider("gemini");
                          setModel("gemini-3.5-flash");
                        }}
                        className={cn(
                          "p-3 rounded-2xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5",
                          provider === "gemini"
                            ? "border-zinc-900 bg-zinc-900 text-white shadow-md scale-102"
                            : "border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-650"
                        )}
                      >
                        <Zap size={16} className={provider === "gemini" ? "text-amber-400" : "text-zinc-400"} />
                        <span className="text-xs font-bold font-sans">Google Gemini</span>
                      </button>

                      <button
                        onClick={() => {
                          setProvider("openai");
                          setModel("gpt-4o-mini");
                        }}
                        className={cn(
                          "p-3 rounded-2xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5",
                          provider === "openai"
                            ? "border-zinc-900 bg-zinc-900 text-white shadow-md scale-102"
                            : "border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-650"
                        )}
                      >
                        <Compass size={16} className={provider === "openai" ? "text-teal-400" : "text-zinc-400"} />
                        <span className="text-xs font-bold font-sans">OpenAI GPT</span>
                      </button>

                      <button
                        onClick={() => {
                          setProvider("groq");
                          setModel("llama-3.3-70b-versatile");
                        }}
                        className={cn(
                          "p-3 rounded-2xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1.5",
                          provider === "groq"
                            ? "border-zinc-900 bg-zinc-900 text-white shadow-md scale-102"
                            : "border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-650"
                        )}
                      >
                        <MapPin size={16} className={provider === "groq" ? "text-indigo-400" : "text-zinc-400"} />
                        <span className="text-xs font-bold font-sans">Groq Llama</span>
                      </button>
                    </div>

                    {/* Model selector dropdown */}
                    <div className="p-4 bg-zinc-50/50 border border-zinc-200 rounded-2xl">
                      <label className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider">Model Selection</label>
                      <select
                        value={model}
                        onChange={(e) => setModel(e.target.value)}
                        className="w-full text-xs border border-zinc-200 bg-white rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-zinc-400 mt-1.5"
                      >
                        {provider === "gemini" && (
                          <>
                            <option value="gemini-3.5-flash">gemini-3.5-flash (Fast & System default)</option>
                            <option value="gemini-3.1-pro-preview">gemini-3.1-pro-preview (Ultra Reasoning)</option>
                          </>
                        )}
                        {provider === "openai" && (
                          <>
                            <option value="gpt-4o-mini">gpt-4o-mini (Default high performance)</option>
                            <option value="gpt-4o">gpt-4o (State of the art reasoning)</option>
                          </>
                        )}
                        {provider === "groq" && (
                          <>
                            <option value="llama-3.3-70b-versatile">llama-3.3-70b-versatile (Hyper fast & precise)</option>
                            <option value="mixtral-8x7b-32768">mixtral-8x7b-32768 (Deep context reasoning)</option>
                          </>
                        )}
                      </select>
                    </div>

                    {/* Dynamic API keys setup */}
                    <div className="space-y-4">
                      {provider === "gemini" && (
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider">Gemini API Key</label>
                            <span className="text-[9px] bg-emerald-50 text-emerald-700 border border-emerald-250 font-bold px-1.5 py-0.5 rounded">Default Active (Free)</span>
                          </div>
                          <div className="relative">
                            <input
                              type={showGeminiKey ? "text" : "password"}
                              value={geminiKey}
                              onChange={(e) => setGeminiKey(e.target.value)}
                              placeholder="Using system-level default key (Free) - or paste custom key..."
                              className="w-full text-xs border border-zinc-200 bg-white rounded-xl px-4 py-2.5 pr-10 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                            />
                            <button
                              type="button"
                              onClick={() => setShowGeminiKey(!showGeminiKey)}
                              className="absolute right-3 top-2.5 text-zinc-400 hover:text-zinc-650 cursor-pointer"
                            >
                              {showGeminiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>
                      )}

                      {provider === "openai" && (
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider">OpenAI API Key</label>
                            <span className="text-[9px] bg-indigo-50 text-indigo-700 border border-indigo-250 font-bold px-1.5 py-0.5 rounded">Required</span>
                          </div>
                          <div className="relative">
                            <input
                              type={showOpenaiKey ? "text" : "password"}
                              value={openaiKey}
                              onChange={(e) => setOpenaiKey(e.target.value)}
                              placeholder="sk-..."
                              className="w-full text-xs border border-zinc-200 bg-white rounded-xl px-4 py-2.5 pr-10 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                            />
                            <button
                              type="button"
                              onClick={() => setShowOpenaiKey(!showOpenaiKey)}
                              className="absolute right-3 top-2.5 text-zinc-400 hover:text-zinc-650 cursor-pointer"
                            >
                              {showOpenaiKey ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>
                      )}

                      {provider === "groq" && (
                        <div>
                          <div className="flex items-center justify-between mb-1.5">
                            <label className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider">Groq API Key</label>
                            <span className="text-[9px] bg-indigo-50 text-indigo-700 border border-indigo-250 font-bold px-1.5 py-0.5 rounded">Required</span>
                          </div>
                          <div className="relative">
                            <input
                              type={showGroqKey ? "text" : "password"}
                              value={groqKey}
                              onChange={(e) => setGroqKey(e.target.value)}
                              placeholder="gsk_..."
                              className="w-full text-xs border border-zinc-200 bg-white rounded-xl px-4 py-2.5 pr-10 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                            />
                            <button
                              type="button"
                              onClick={() => setShowGroqKey(!showGroqKey)}
                              className="absolute right-3 top-2.5 text-zinc-400 hover:text-zinc-650 cursor-pointer"
                            >
                              {showGroqKey ? <EyeOff size={16} /> : <Eye size={16} />}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {activeTab === "auth" && (
                  <div className="space-y-5 animate-in fade-in duration-150">
                    {isPlaceholder && (
                      <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-2xl space-y-1">
                        <div className="flex items-center gap-1.5 text-amber-850 text-xs font-bold">
                          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 animate-pulse" />
                          Guest Mode (local browser storage)
                        </div>
                        <p className="text-[10px] text-amber-800 leading-relaxed">
                          Firebase is not configured yet. All AI features work locally; your graphs are saved in this browser. Sign in will work once Firebase env vars are set on the server.
                        </p>
                      </div>
                    )}

                    {currentUser ? (
                      /* Authenticated state */
                      <div className="space-y-5">
                        <div className="p-4 bg-zinc-50 border border-zinc-200 rounded-2xl flex flex-col gap-2">
                          <span className="text-[10px] font-bold uppercase text-zinc-500 tracking-wider">Cloud Account</span>
                          <div>
                            <p className="text-sm font-bold text-zinc-800">{currentUser.email}</p>
                            <p className="text-[10px] text-zinc-400 font-mono mt-0.5">User ID: {currentUser.uid}</p>
                          </div>
                        </div>

                        <div className="p-4 bg-zinc-50/50 border border-zinc-200 rounded-2xl space-y-4">
                          <div>
                            <h4 className="text-xs font-bold text-zinc-800">Cloud Sync Settings</h4>
                            <p className="text-[11px] text-zinc-400 mt-0.5">Toggle auto-save to ensure graph configurations are secure.</p>
                          </div>

                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-zinc-700">Auto-Sync Changes to Cloud</span>
                            <button
                              onClick={() => setIsAutoSyncEnabled(!isAutoSyncEnabled)}
                              className={cn(
                                "w-12 h-6 p-1 rounded-full transition-all cursor-pointer relative flex items-center",
                                isAutoSyncEnabled ? "bg-zinc-900 justify-end" : "bg-zinc-200 justify-start"
                              )}
                              title="Toggle Auto-sync"
                            >
                              <div className="w-4 h-4 rounded-full bg-white shadow-sm transition-all" />
                            </button>
                          </div>

                          <div className="flex gap-2.5 pt-1">
                            <button
                              onClick={saveGraphToCloud}
                              disabled={cloudSyncStatus === "syncing"}
                              className="flex-1 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-sm disabled:opacity-50"
                            >
                              {cloudSyncStatus === "syncing" && <Loader2 size={14} className="animate-spin" />}
                              Sync Work Now
                            </button>
                            <button
                              onClick={handleLogout}
                              className="px-4 py-2.5 border border-zinc-200 hover:bg-zinc-100 text-zinc-650 rounded-xl text-xs font-bold cursor-pointer transition-colors"
                            >
                              Sign Out
                            </button>
                          </div>
                        </div>

                        <p className="text-[11px] text-zinc-400 leading-relaxed text-center">
                          🔒 Cloud workspaces and custom LLM API states are bound to your secure ID. They are never logged or sold.
                        </p>
                      </div>
                    ) : (
                      /* Not logged in: Show forms */
                      <div className="space-y-4">
                        <div className="flex border-b border-zinc-150 select-none mb-4">
                          <button
                            onClick={() => {
                              setIsSignUp(false);
                              setAuthError("");
                            }}
                            className={cn(
                              "flex-1 text-center py-2 text-xs font-bold transition-all cursor-pointer border-b-2",
                              !isSignUp ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-400"
                            )}
                          >
                            Log In
                          </button>
                          <button
                            onClick={() => {
                              setIsSignUp(true);
                              setAuthError("");
                            }}
                            className={cn(
                              "flex-1 text-center py-2 text-xs font-bold transition-all cursor-pointer border-b-2",
                              isSignUp ? "border-zinc-900 text-zinc-900" : "border-transparent text-zinc-400"
                            )}
                          >
                            Create Account
                          </button>
                        </div>

                        {authError && (
                          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-[11px] text-rose-600 leading-relaxed font-semibold">
                            ⚠️ {authError}
                          </div>
                        )}

                        <form onSubmit={handleAuthSubmit} className="space-y-3.5">
                          <div>
                            <label className="text-[10px] font-bold text-zinc-450 uppercase block mb-1">Email Address</label>
                            <input
                              type="email"
                              required
                              value={email}
                              onChange={(e) => setEmail(e.target.value)}
                              placeholder="developer@studio.com"
                              className="w-full text-xs border border-zinc-200 bg-white rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-zinc-450 uppercase block mb-1">Password</label>
                            <input
                              type="password"
                              required
                              value={password}
                              onChange={(e) => setPassword(e.target.value)}
                              placeholder="••••••••"
                              className="w-full text-xs border border-zinc-200 bg-white rounded-xl px-3.5 py-2.5 focus:outline-none focus:ring-1 focus:ring-zinc-400"
                            />
                          </div>

                          <button
                            type="submit"
                            disabled={authLoading}
                            className="w-full py-2.5 bg-zinc-900 hover:bg-zinc-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer shadow-md disabled:opacity-50 mt-4"
                          >
                            {authLoading ? (
                              <Loader2 size={14} className="animate-spin" />
                            ) : isSignUp ? (
                              "Register Account"
                            ) : (
                              "Sign In"
                            )}
                          </button>
                        </form>

                        {!isPlaceholder && (
                          <>
                            <div className="relative my-4">
                              <div className="absolute inset-0 flex items-center">
                                <div className="w-full border-t border-zinc-200" />
                              </div>
                              <div className="relative flex justify-center text-[10px] uppercase">
                                <span className="bg-white px-2 text-zinc-400 font-bold">or</span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={handleGoogleSignIn}
                              disabled={authLoading}
                              className="w-full py-2.5 border border-zinc-200 hover:bg-zinc-50 text-zinc-800 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                            >
                              {authLoading ? (
                                <Loader2 size={14} className="animate-spin" />
                              ) : (
                                <>
                                  <svg className="w-4 h-4" viewBox="0 0 24 24">
                                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                                  </svg>
                                  Continue with Google
                                </>
                              )}
                            </button>
                          </>
                        )}

                        <p className="text-[10px] text-zinc-400 leading-relaxed text-center pt-2">
                          Create an account to securely sync infinite canvas node trees and custom API configuration profiles completely free.
                        </p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Footer */}
            <div className="p-4 border-t border-zinc-150 bg-zinc-50 flex justify-end">
              <button
                onClick={() => {
                  localStorage.setItem("ai_provider", provider);
                  localStorage.setItem("ai_model", model);
                  localStorage.setItem("api_key_gemini", geminiKey);
                  localStorage.setItem("api_key_openai", openaiKey);
                  localStorage.setItem("api_key_groq", groqKey);
                  setIsSettingsOpen(false);
                }}
                className="px-5 py-2 rounded-xl bg-zinc-900 text-white text-xs font-bold hover:bg-zinc-800 transition-colors cursor-pointer"
              >
                Save & Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function GraphCanvas() {
  return (
    <ReactFlowProvider>
      <GraphInner />
    </ReactFlowProvider>
  );
}
