import { create } from "zustand";
import { Node, Edge, addEdge, Connection, applyNodeChanges, applyEdgeChanges, NodeChange, EdgeChange } from "@xyflow/react";
import { v4 as uuidv4 } from "uuid";

export type NodeCategory = "Root" | "General" | "Merged";

export interface NodeData extends Record<string, unknown> {
  prompt: string;
  response: string;
  category: NodeCategory;
  status: "Generated" | "Approved" | "Pruned";
  isRoot?: boolean;
  isLocked?: boolean;
  isMinimized?: boolean;
  chatId?: string;
  onBranch?: (id: string, prompt: string) => void;
  branchBehavior?: "inherit" | "concurrent" | "strict";
  dragSubtree?: boolean;
}

interface GraphState {
  nodes: Node<NodeData>[];
  edges: Edge[];
  isSelectionMode: boolean;
  hiddenNodes: Set<string>;
  allowConcurrentBranching: boolean;
  autoFocusNewNode: boolean;
  pendingGenerations: Record<string, boolean>;
  setAllowConcurrentBranching: (val: boolean) => void;
  setAutoFocusNewNode: (val: boolean) => void;
  setPendingGeneration: (nodeId: string, pending: boolean) => void;
  setBranchBehavior: (nodeId: string, behavior: "inherit" | "concurrent" | "strict") => void;
  onNodesChange: (changes: NodeChange<Node<NodeData>>[]) => void;
  onEdgesChange: (changes: EdgeChange[]) => void;
  onConnect: (connection: Connection) => void;
  setNodes: (nodes: Node<NodeData>[]) => void;
  setEdges: (edges: Edge[]) => void;
  addNodes: (newNodes: Node<NodeData>[]) => void;
  addEdges: (newEdges: Edge[]) => void;
  pruneNode: (nodeId: string) => void;
  approveNode: (nodeId: string) => void;
  deleteNode: (nodeId: string) => void;
  toggleDragSubtree: (nodeId: string) => void;
  toggleNodeSelection: (nodeId: string) => void;
  setSelectionMode: (mode: boolean) => void;
  toggleCollapse: (nodeId: string) => void;
  setOnBranch: (fn: (id: string, prompt: string) => void) => void;
  onBranch?: (id: string, prompt: string) => void;
  resetGraph: () => void;
  setChatLock: (chatId: string, locked: boolean) => void;
  setChatMinimized: (chatId: string, minimized: boolean) => void;
  organizeChat: (chatId: string) => void;
}

export const useGraphStore = create<GraphState>((set, get) => ({
  nodes: [],
  edges: [],
  isSelectionMode: false,
  hiddenNodes: new Set(),
  allowConcurrentBranching: true,
  autoFocusNewNode: true,
  pendingGenerations: {},
  setAllowConcurrentBranching: (val) => set({ allowConcurrentBranching: val }),
  setAutoFocusNewNode: (val) => set({ autoFocusNewNode: val }),
  setPendingGeneration: (nodeId, pending) => set({
    pendingGenerations: {
      ...get().pendingGenerations,
      [nodeId]: pending
    }
  }),
  setBranchBehavior: (nodeId, behavior) => {
    set({
      nodes: get().nodes.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, branchBehavior: behavior } } : node
      ),
    });
  },
  setOnBranch: (fn) => set({ onBranch: fn }),
  onNodesChange: (changes) => {
    set({
      nodes: applyNodeChanges(changes, get().nodes),
    });
  },
  onEdgesChange: (changes) => {
    set({
      edges: applyEdgeChanges(changes, get().edges),
    });
  },
  onConnect: (connection) => {
    set({
      edges: addEdge(connection, get().edges),
    });
  },
  setNodes: (nodes) => set({ nodes }),
  setEdges: (edges) => set({ edges }),
  addNodes: (newNodes) => set({ nodes: [...get().nodes, ...newNodes] }),
  addEdges: (newEdges) => set({ edges: [...get().edges, ...newEdges] }),
  pruneNode: (nodeId) => {
    set({
      nodes: get().nodes.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, status: "Pruned" } } : node
      ),
    });
  },
  approveNode: (nodeId) => {
    set({
      nodes: get().nodes.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, status: "Approved" } } : node
      ),
    });
  },
  deleteNode: (nodeId) => {
    set({
      nodes: get().nodes.filter((node) => node.id !== nodeId),
      edges: get().edges.filter((edge) => edge.source !== nodeId && edge.target !== nodeId),
    });
  },
  toggleDragSubtree: (nodeId) => {
    set({
      nodes: get().nodes.map((node) =>
        node.id === nodeId ? { ...node, data: { ...node.data, dragSubtree: !node.data.dragSubtree } } : node
      ),
    });
  },
  toggleNodeSelection: (nodeId) => {
    set({
      nodes: get().nodes.map((node) =>
        node.id === nodeId ? { ...node, selected: !node.selected } : node
      ),
    });
  },
  setSelectionMode: (mode) => set({ isSelectionMode: mode }),
  toggleCollapse: (nodeId) => {
    const { edges, hiddenNodes } = get();
    const newHiddenNodes = new Set(hiddenNodes);
    
    // Recursive function to find all children
    const getChildren = (id: string): string[] => {
      return edges
        .filter(e => e.source === id)
        .map(e => e.target);
    };

    const allChildren: string[] = [];
    const stack = getChildren(nodeId);
    while (stack.length > 0) {
      const current = stack.pop()!;
      allChildren.push(current);
      stack.push(...getChildren(current));
    }

    const isCurrentlyCollapsed = allChildren.length > 0 && allChildren.every(id => newHiddenNodes.has(id));

    if (isCurrentlyCollapsed) {
      allChildren.forEach(id => newHiddenNodes.delete(id));
    } else {
      allChildren.forEach(id => newHiddenNodes.add(id));
    }

    set({ hiddenNodes: newHiddenNodes });
  },
  resetGraph: () => set({ nodes: [], edges: [], hiddenNodes: new Set() }),
  setChatLock: (chatId, locked) => {
    set({
      nodes: get().nodes.map((node) =>
        node.id === chatId ? { ...node, data: { ...node.data, isLocked: locked } } : node
      ),
    });
  },
  setChatMinimized: (chatId, minimized) => {
    set({
      nodes: get().nodes.map((node) =>
        node.id === chatId ? { ...node, data: { ...node.data, isMinimized: minimized } } : node
      ),
    });
  },
  organizeChat: (chatId) => {
    const { nodes, edges } = get();
    const rootNode = nodes.find(n => n.id === chatId && n.data.isRoot);
    if (!rootNode) return;

    // 1. Find all nodes of the chat
    const chatNodes = nodes.filter(n => n.data.chatId === chatId);
    const chatEdges = edges.filter(e => {
      const src = nodes.find(n => n.id === e.source);
      return src && src.data.chatId === chatId;
    });

    // 2. Build tree structure mapping node ID to children node IDs
    const adj: Record<string, string[]> = {};
    chatNodes.forEach(n => { adj[n.id] = []; });
    chatEdges.forEach(e => {
      if (adj[e.source] && adj[e.target]) {
        adj[e.source].push(e.target);
      }
    });

    // 3. Compute subtree widths
    const subtreeWidths: Record<string, number> = {};
    const computeSubtreeWidth = (id: string): number => {
      const kids = adj[id] || [];
      if (kids.length === 0) {
        subtreeWidths[id] = 1;
        return 1;
      }
      const w = kids.reduce((acc, kidId) => acc + computeSubtreeWidth(kidId), 0);
      subtreeWidths[id] = w;
      return w;
    };
    computeSubtreeWidth(chatId);

    // 4. Assign positions recursively
    const positions: Record<string, { x: number; y: number }> = {};
    const VERTICAL_SPACING = 560;
    const HORIZONTAL_SPACING = 660;

    const layoutNode = (id: string, x: number, y: number) => {
      positions[id] = { x, y };
      const kids = adj[id] || [];
      if (kids.length === 0) return;

      const totalChildrenWidth = kids.reduce((sum, kidId) => sum + subtreeWidths[kidId], 0);
      let currentX = x - ((totalChildrenWidth - 1) * HORIZONTAL_SPACING) / 2;

      kids.forEach(kidId => {
        const kidWidth = subtreeWidths[kidId];
        const slotCenter = currentX + ((kidWidth - 1) * HORIZONTAL_SPACING) / 2;
        layoutNode(kidId, slotCenter, y + VERTICAL_SPACING);
        currentX += kidWidth * HORIZONTAL_SPACING;
      });
    };

    // Begin recursion from the root node's current position to preserve relative region placement
    const rootX = rootNode.position.x;
    const rootY = rootNode.position.y;
    layoutNode(chatId, rootX, rootY);

    // Update positions
    set({
      nodes: nodes.map(n => {
        if (positions[n.id]) {
          return {
            ...n,
            position: positions[n.id]
          };
        }
        return n;
      })
    });
  },
}));

export const isStrictBehaviorActiveForNode = (
  nodeId: string,
  nodes: any[],
  allowConcurrentBranching: boolean
): boolean => {
  const currentNode = nodes.find((n: any) => n.id === nodeId);
  if (!currentNode) return false;
  
  const rootNode = nodes.find((n: any) => n.id === currentNode.data.chatId && n.data.isRoot);
  const behavior = rootNode?.data?.branchBehavior || "inherit";
  
  if (behavior === "strict") {
    return true;
  }
  if (behavior === "concurrent") {
    return false;
  }
  
  return !allowConcurrentBranching;
};
