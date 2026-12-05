-- | `<MiniMapNodes />` — renders each node through the user-supplied
-- | `nodeComponent` (defaulting to `miniMapNode`). Mirrors
-- | `xyflow/.../MiniMap/MiniMapNodes.tsx`.
-- |
-- | As upstream's does, the list subscribes to the node ids alone, and a
-- | `memo` wrapper per node subscribes to that node's own drawing. So a store
-- | update re-renders a minimap node only when that node's user node,
-- | position, or size changed: a pan re-renders none, and a drag re-renders
-- | the dragged node's.
module React.Additional.MiniMap.Nodes
  ( miniMapNodes
  ) where

import Prelude

import System.Utils.AsWritten (mapped) as AsWritten

import System.Utils.Lookup as Lookup

import Data.Maybe (Maybe(..), fromMaybe)
import Data.Newtype (unwrap)
import Data.Nullable (Nullable, toMaybe, toNullable)
import Effect (Effect)
import Effect.Unsafe (unsafePerformEffect)
import React.Basic (JSX, ReactComponent, element, fragment, keyed)
import React.Basic.Hooks (Hook, UnsafeReference(..), UseMemo, memo, reactComponent, useMemo)
import React.Basic.Hooks as React
import React.Additional.MiniMap.Node (miniMapNode)
import React.Hook.Store (shallow, useStoreWith)
import React.Types.Component (MiniMapNodeAttribute(..), MiniMapNodeProps, MiniMapNodesProps)
import React.Types.Nodes (Node)
import React.Types.Store (ReactFlowState)
import System.Types.Ids (NodeId)
import System.Utils.General (getNodeDimensions, nodeHasDimensions)
import Web.UIEvent.MouseEvent (MouseEvent)

-- | TS `typeof window === 'undefined' || !!window.chrome ? 'crispEdges' :
-- | 'geometricPrecision'`: crisp on a server and in Chrome, precise
-- | elsewhere.
foreign import shapeRenderingNow :: Effect String

-- | TS `selectorNodeIds`: `s.nodes.map((node) => node.id)`, compared with
-- | `shallow`, so the list re-renders only when a node is added, removed, or
-- | moved in the array.
selectNodeIds :: forall n e. ReactFlowState n e -> Array NodeId
selectNodeIds s = AsWritten.mapped _.id s.nodes

-- | TS `GetMiniMapNodeAttribute`: what a minimap node's colour, stroke
-- | colour, or class is, given its node.
type AttributeFunction n = Node n -> Maybe String

-- | TS `getAttrFunction`: the consumer's own function, or a new function
-- | that returns the value on each render. Upstream's wrapper is `memo`, so
-- | which one it gets decides whether a re-render of the list re-renders
-- | every minimap node: the consumer's function is the same one each time,
-- | and the function made for a value, `nodeClassName`'s default `''` among
-- | them, is a new one each time.
useAttributeFunction
  :: forall n
   . Maybe (MiniMapNodeAttribute n)
  -> Hook
       (UseMemo (UnsafeReference (Nullable (Node n -> String))) (AttributeFunction n))
       (AttributeFunction n)
useAttributeFunction attribute = React.do
  let
    consumers = toNullable case attribute of
      Just (AttributeOf f) -> Just f
      _ -> Nothing
  ofConsumers <- useMemo (UnsafeReference consumers) \_ -> attributeFunction attribute
  pure case attribute of
    Just (AttributeOf _) -> ofConsumers
    _ -> attributeFunction attribute

attributeFunction :: forall n. Maybe (MiniMapNodeAttribute n) -> AttributeFunction n
attributeFunction attribute node = case attribute of
  Just (AttributeValue value) -> Just value
  Just (AttributeOf f) -> Just (f node)
  Nothing -> Nothing

miniMapNodes :: forall n. ReactComponent (MiniMapNodesProps n)
miniMapNodes =
  unsafePerformEffect $ memo $ reactComponent "MiniMapNodes"
    \(props :: MiniMapNodesProps n) -> React.do
      nodeIds <- useStoreWith selectNodeIds shallow
      nodeColorFunc <- useAttributeFunction props.nodeColor
      nodeStrokeColorFunc <- useAttributeFunction props.nodeStrokeColor
      nodeClassNameFunc <- useAttributeFunction props.nodeClassName
      let
        shapeRendering = unsafePerformEffect shapeRenderingNow
        nodeComponent = fromMaybe miniMapNode props.nodeComponent
      pure $ fragment $ nodeIds <#> \id ->
        keyed (unwrap id) $ element nodeComponentWrapper
          { id
          , nodeColorFunc
          , nodeStrokeColorFunc
          , nodeClassNameFunc
          , nodeBorderRadius: props.nodeBorderRadius
          , nodeStrokeWidth: props.nodeStrokeWidth
          , nodeComponent
          , onClick: props.onClick
          , shapeRendering
          }

type NodeComponentWrapperProps n =
  { id :: NodeId
  , nodeColorFunc :: AttributeFunction n
  , nodeStrokeColorFunc :: AttributeFunction n
  , nodeClassNameFunc :: AttributeFunction n
  , nodeBorderRadius :: Number
  , nodeStrokeWidth :: Maybe Number
  , nodeComponent :: ReactComponent MiniMapNodeProps
  , onClick :: Maybe (MouseEvent -> String -> Effect Unit)
  , shapeRendering :: String
  }

-- | What one minimap node draws, compared with `shallow`. `node` is the
-- | consumer's node, `internals.userNode`, held as itself rather than in a
-- | `Just`, so that an unchanged node compares equal.
type Drawing n =
  { node :: Nullable (Node n)
  , x :: Number
  , y :: Number
  , width :: Number
  , height :: Number
  }

-- | TS `NodeComponentWrapperInner`'s selector. Upstream reads each minimap
-- | node from `internals.userNode`, the node the consumer wrote, and only its
-- | position from the internal node. So a node is drawn only when the
-- | consumer's own node has a size — `measured`, `width`, or `initialWidth`,
-- | which a flow that ignores its dimension changes never gets — and its
-- | colour, class, selection, and style are the consumer's node's.
selectDrawing :: forall n e. NodeId -> ReactFlowState n e -> Drawing n
selectDrawing id s = case Lookup.get id s.nodeLookup of
  Nothing -> { node: toNullable Nothing, x: 0.0, y: 0.0, width: 0.0, height: 0.0 }
  Just internal ->
    let
      node = internal.internals.userNode
      dims = fromMaybe { width: 0.0, height: 0.0 } (getNodeDimensions node)
    in
      { node: toNullable (Just node)
      , x: internal.internals.positionAbsolute.x
      , y: internal.internals.positionAbsolute.y
      , width: dims.width
      , height: dims.height
      }

-- | TS `NodeComponentWrapper`, `memo` as upstream's is.
nodeComponentWrapper :: forall n. ReactComponent (NodeComponentWrapperProps n)
nodeComponentWrapper =
  unsafePerformEffect $ memo $ reactComponent "NodeComponentWrapper"
    \(props :: NodeComponentWrapperProps n) -> React.do
      drawing <- useStoreWith (selectDrawing props.id) shallow
      pure case toMaybe drawing.node of
        Just node | node.hidden /= Just true && nodeHasDimensions node ->
          drawNode props drawing node
        _ -> mempty

drawNode :: forall n. NodeComponentWrapperProps n -> Drawing n -> Node n -> JSX
drawNode props drawing node =
  element props.nodeComponent
    { id: unwrap node.id
    , x: drawing.x
    , y: drawing.y
    , width: drawing.width
    , height: drawing.height
    , borderRadius: props.nodeBorderRadius
    -- TS `nodeClassName` defaults to `''`.
    , className: fromMaybe "" (props.nodeClassNameFunc node)
    , color: props.nodeColorFunc node
    , shapeRendering: props.shapeRendering
    , strokeColor: props.nodeStrokeColorFunc node
    , strokeWidth: props.nodeStrokeWidth
    , style: node.style
    , selected: node.selected == Just true
    , onClick: props.onClick
    }
