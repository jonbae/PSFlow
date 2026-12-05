-- | `<NodeWrapper />` — the per-node React wrapper. Mirrors
-- | `xyflow/packages/react/src/components/NodeWrapper/index.tsx`.
-- |
-- | Responsibilities:
-- |
-- |   1. Project the current node + parent flag from the store via
-- |      `useStore` (slice carries `UnsafeReference (InternalNode n)`
-- |      so the slice re-renders the wrapper only when the reducer
-- |      produces a new node object).
-- |   2. Resolve the user-supplied node component from
-- |      `props.nodeTypes` with fallback to `builtinNodeTypes`. On
-- |      miss, fire `onError "003"` and substitute the consumer's own
-- |      `default` node type, or the built-in `defaultNode` without one.
-- |   3. Mount `useNodeObserver`, which hands the `<div>` to the shared
-- |      `ResizeObserver` and returns its ref, and then `useDrag` on that
-- |      ref.
-- |   4. Mount `useMoveSelectedNodes` for arrow-key nudging.
-- |   5. Render a `<div>` with the standard `react-flow__node*` class
-- |      names, computed inline style, data attrs, click / mouse /
-- |      keyboard / focus handlers, and wrap the resolved user
-- |      component in `<NodeIdContext.Provider value={id}>`.
-- |
-- | **Fidelity notes.**
-- |   * `memo` is applied to the public export. The default `Object.is`
-- |     equality won't actually skip renders for record props
-- |     (records are freshly allocated each call); same gap as
-- |     `React.Handle` and the built-in edge ports.
-- |   * The ref that `useNodeObserver` returns is on the `<div>`, and feeds
-- |     `useDrag` and — since [#27](https://github.com/jonbae/PSFlow/issues/27)
-- |     — `handleNodeClick`, which blurs it on the next animation frame
-- |     when a click deselects the node. It is **not** a `forwardRef`,
-- |     and TS's is not either: `NodeWrapper` is internal and nothing
-- |     hands it a ref. The note that used to stand here called that a
-- |     deferral; there was nothing to defer.
-- |   * `node.style.width` / `node.style.height` string fallbacks for
-- |     inline dimensions are deferred (`Style` is `Foreign` with no
-- |     typed accessor yet).
-- |   * `node.focusable` overrides `nodesFocusable` only when present,
-- |     `role` is `node.ariaRole` falling back to "group" for a focusable
-- |     node and to no attribute otherwise, and `node.domAttributes` is
-- |     spread last onto the `<div>`, as TS writes all three.
module React.Component.NodeWrapper
  ( nodeWrapper
  , mkDragStoreItems
  ) where

import Prelude

import System.Utils.Lookup as Lookup

import Record as Record
import Type.Proxy (Proxy(..))

import Data.Array (elem, null) as Array
import Data.Foldable (for_)
import Data.Map (lookup) as Map
import Data.Maybe (Maybe(..), fromMaybe, isJust, isNothing)
import Data.Newtype (unwrap)
import Data.Nullable (toMaybe)
import Effect (Effect)
import Effect.Unsafe (unsafePerformEffect)
import Foreign (Foreign, unsafeToForeign)
import Foreign.Object (Object)
import Foreign.Object (lookup) as Object
import React.Basic (ReactComponent, element)
import React.Basic.Events (EventHandler, handler, handler_, syntheticEvent)
import React.Basic.Hooks (UnsafeReference(..), memo, reactComponent, useMemo)
import React.Basic.Hooks as React
import React.Component.NodeWrapper.Util (arrowKeyDiffs, builtinNodeTypes, getNodeInlineStyleDimensions, nodeTransform)
import React.Container.A11yDescriptions (ariaNodeDescKey)
import React.Context.NodeId (nodeIdProvider)
import React.FFI.DOM (div_, opt, spreadOver)
import React.Hook.Drag (useDrag)
import React.Hook.MoveSelectedNodes (useMoveSelectedNodes)
import React.Hook.NodeObserver (useNodeObserver)
import React.Hook.Store (UseStoreApi, useStore, useStoreApi)
import React.Node.Util (handleNodeClick, moveNodesByArrowKey)
import React.Store.Action (Action(..))
import React.Store.PanBy as StorePanBy
import React.Store.Shell (Store)
import React.Types.Nodes
  ( InternalNode
  , Node
  , NodeMouseHandler
  , NodeProps
  , NodeTypesMap
  , NodeWrapperProps
  )
import React.Types.Store (ReactFlowState)
import System.Constants (ErrorCode(..), elementSelectionKeys, errorMessage)
import System.Types.Opaque (unOpaque)
import System.Types.Geometry (Transform(..))
import System.Types.Ids (NodeId(..), nodeToParent)
import System.Types.Node (OnError)
import System.Utils.Dom (isInputDOMNode)
import System.Utils.General (getNodeDimensions, nodeHasDimensions)
import System.Utils.Graph (getNodesInside)
import System.XYDrag (DragStoreItems)
import Unsafe.Coerce (unsafeCoerce)
import Web.DOM.Element as Element
import Web.DOM.ParentNode (QuerySelector(..))
import Web.Event.Event (preventDefault)
import Web.HTML.HTMLDivElement (toElement)
import Web.UIEvent.KeyboardEvent (KeyboardEvent)
import Web.UIEvent.KeyboardEvent
  ( key
  , shiftKey
  , toEvent
  ) as KE
import Web.UIEvent.MouseEvent (MouseEvent)

-- | Bridge to merge two `Foreign` style objects ({...base, ...override}).
foreign import mergeStyles :: Foreign -> Foreign -> Foreign

-- | Bridge so the styled wrapper can pass a typed `style` PS record to
-- | React without forcing the record's row through PS's `Lacks` constraints.
toForeignStyle :: forall r. Record r -> Foreign
toForeignStyle = unsafeCoerce

emptyForeign :: Foreign
emptyForeign = unsafeCoerce ({} :: {})

-- ----------------------------------------------------------------------------
-- Slice + node-type resolution
-- ----------------------------------------------------------------------------

type NodeWrapperSlice n =
  { node :: UnsafeReference (InternalNode n)
  , isParent :: Boolean
  }

selectNodeSlice
  :: forall n e. NodeId -> ReactFlowState n e -> NodeWrapperSlice n
selectNodeSlice nodeId state =
  { node: UnsafeReference (fromMaybe (placeholderNode nodeId) (Lookup.get nodeId state.nodeLookup))
  -- TS `s.parentLookup.has(id)`.
  , isParent: Lookup.has (nodeToParent nodeId) state.parentLookup
  }

placeholderNode :: forall n. NodeId -> InternalNode n
placeholderNode nodeId =
  let
    originalUserNode =
      { id: nodeId
      , position: { x: 0.0, y: 0.0 }
      , data: (unsafeCoerce {} :: n)
      , sourcePosition: Nothing
      , targetPosition: Nothing
      , hidden: Just true
      , selected: Nothing
      , dragging: Nothing
      , draggable: Nothing
      , selectable: Nothing
      , connectable: Nothing
      , deletable: Nothing
      , dragHandle: Nothing
      , width: Nothing
      , height: Nothing
      , initialWidth: Nothing
      , initialHeight: Nothing
      , parentId: Nothing
      , zIndex: Nothing
      , extent: Nothing
      , expandParent: Nothing
      , resizing: Nothing
      , ariaLabel: Nothing
      , origin: Nothing
      , handles: Nothing
      , measured: { width: Nothing, height: Nothing }
      , nodeType: Nothing
      , className: Nothing
      , style: Nothing
      , focusable: Nothing
      , ariaRole: Nothing
      , domAttributes: Nothing
      }
  in
    Record.insert (Proxy :: Proxy "internals")
      { positionAbsolute: { x: 0.0, y: 0.0 }
      , z: 0.0
      , rootParentIndex: Nothing
      , handleBounds: Nothing
      , bounds: Nothing
      , userNode: originalUserNode
      }
      originalUserNode

nodeTypesAsObject
  :: Maybe NodeTypesMap
  -> Object (ReactComponent (NodeProps Foreign))
nodeTypesAsObject = case _ of
  Nothing -> unsafeCoerce ({} :: {})
  Just t -> unsafeCoerce t

resolveNodeComponent
  :: Maybe NodeTypesMap
  -> Maybe OnError
  -> String
  -> Effect { nodeType :: String, component :: ReactComponent (NodeProps Foreign) }
resolveNodeComponent mTypes mOnError nodeType = do
  let typesObj = nodeTypesAsObject mTypes
  case Object.lookup nodeType typesObj of
    Just c -> pure { nodeType, component: c }
    Nothing -> case Object.lookup nodeType builtinNodeTypes of
      Just c -> pure { nodeType, component: c }
      Nothing -> do
        for_ mOnError \cb -> cb "003" (errorMessage (E003 nodeType))
        -- TS `nodeTypes?.['default'] || builtinNodeTypes.default`: the
        -- consumer's own default node type wins over the built-in one.
        case Object.lookup "default" typesObj of
          Just c -> pure { nodeType: "default", component: c }
          Nothing -> case Object.lookup "default" builtinNodeTypes of
            Just c -> pure { nodeType: "default", component: c }
            Nothing ->
              -- Unreachable: the registry always carries "default".
              pure { nodeType: "default", component: unsafeCoerce {} }

-- ----------------------------------------------------------------------------
-- Drag-store-items adapter
-- ----------------------------------------------------------------------------

-- | Build the snapshot the drag controller reads each tick. Wraps the
-- | store actions in the closure shapes the system-layer expects.
mkDragStoreItems
  :: forall n e
   . Store n e
  -> Effect (DragStoreItems n e)
mkDragStoreItems store = do
  s <- store.getState
  pure
    { nodes: s.nodes
    , nodeLookup: s.nodeLookup
    , edges: s.edges
    , nodeExtent: s.nodeExtent
    , snapGrid: s.snapGrid
    , snapToGrid: s.snapToGrid
    , nodeOrigin: s.nodeOrigin
    , multiSelectionActive: s.multiSelectionActive
    , domNode: map toElement s.domNode
    , transform: s.transform
    , autoPanOnNodeDrag: s.autoPanOnNodeDrag
    , nodesDraggable: s.nodesDraggable
    , selectNodesOnDrag: s.selectNodesOnDrag
    , nodeDragThreshold: s.nodeDragThreshold
    , panBy: StorePanBy.panBy store
    , unselectNodesAndEdges:
        store.dispatch
          (UnselectNodesAndEdges { nodes: Nothing, edges: Nothing })
    , onNodeDragStart: s.onNodeDragStart
    , onNodeDrag: s.onNodeDrag
    , onNodeDragStop: s.onNodeDragStop
    , onSelectionDragStart: s.onSelectionDragStart
    , onSelectionDrag: s.onSelectionDrag
    , onSelectionDragStop: s.onSelectionDragStop
    , updateNodePositions: \items dragging ->
        store.dispatch
(UpdateNodePositions items dragging)
    , autoPanSpeed: Just s.autoPanSpeed
    , onError: s.onError
    }

-- ----------------------------------------------------------------------------
-- Class-name and props for the wrapping <div>
-- ----------------------------------------------------------------------------

buildNodeClassName
  :: { nodeType :: String
     , noPanClassName :: String
     , className :: String
     , isDraggable :: Boolean
     , isSelectable :: Boolean
     , isParent :: Boolean
     , selected :: Boolean
     , dragging :: Boolean
     }
  -> String
buildNodeClassName p = joinSpace
  [ "react-flow__node"
  , "react-flow__node-" <> p.nodeType
  , if p.isDraggable then p.noPanClassName else ""
  , p.className
  , if p.selected then "selected" else ""
  , if p.isSelectable then "selectable" else ""
  , if p.isParent then "parent" else ""
  , if p.isDraggable then "draggable" else ""
  , if p.dragging then "dragging" else ""
  ]

foreign import joinSpace :: Array String -> String

mkNodeProps
  :: forall n
   . InternalNode n
  -> String
  -> Boolean
  -> Boolean
  -> Boolean
  -> Boolean
  -> NodeProps Foreign
mkNodeProps node nodeType selectable draggable connectable dragging =
  { id: unwrap node.id
  , data: (unsafeCoerce node.data) :: Foreign
  , width: dimensions.width
  , height: dimensions.height
  , sourcePosition: node.sourcePosition
  , targetPosition: node.targetPosition
  , dragHandle: node.dragHandle
  , parentId: map unwrap node.parentId
  , type: nodeType
  , dragging
  , zIndex: node.internals.z
  , selectable
  , deletable: fromMaybe true node.deletable
  , selected: fromMaybe false node.selected
  , draggable
  , isConnectable: connectable
  , positionAbsoluteX: node.internals.positionAbsolute.x
  , positionAbsoluteY: node.internals.positionAbsolute.y
  }
  where
  -- Upstream spreads `getNodeDimensions(node)` onto the node component, which
  -- falls back to 0 where ps-flow's helper returns `Nothing`.
  dimensions = fromMaybe { width: 0.0, height: 0.0 } (getNodeDimensions node)

-- ----------------------------------------------------------------------------
-- The component
-- ----------------------------------------------------------------------------

nodeWrapper :: forall n. ReactComponent (NodeWrapperProps n)
nodeWrapper =
  unsafePerformEffect $ memo $ reactComponent "NodeWrapper"
    \(props :: NodeWrapperProps n) -> React.do
      slice <- useStore (selectNodeSlice (NodeId props.id))
      -- Upstream provides the id itself, which compares equal on each render.
      -- A new `Just` would re-render every component inside the node that
      -- reads the context, so it is made once per id.
      providedId <- useMemo props.id \_ -> Just props.id
      let
        UnsafeReference node = slice.node
        nodeTypeInit = fromMaybe "default" node.nodeType
        resolved = unsafePerformEffect
          (resolveNodeComponent props.nodeTypes props.onError nodeTypeInit)
        nodeType = resolved.nodeType
        userComponent = resolved.component

        isDraggable = case node.draggable of
          Just b -> b
          Nothing -> props.nodesDraggable
        isSelectable = case node.selectable of
          Just b -> b
          Nothing -> props.elementsSelectable
        isConnectable = case node.connectable of
          Just b -> b
          Nothing -> props.nodesConnectable
        -- TS: `!!(node.focusable || (nodesFocusable && typeof node.focusable === 'undefined'))`.
        isFocusable = fromMaybe false node.focusable
          || (props.nodesFocusable && isNothing node.focusable)
        userNode :: Node n
        userNode = (unsafeCoerce node) :: Node n
        hasDims = nodeHasDimensions userNode

      store <- (useStoreApi :: React.Hook UseStoreApi _)
      nodeRef <- useNodeObserver
        { node
        , nodeType
        , hasDimensions: hasDims
        , resizeObserver: props.resizeObserver
        }

      dragging <- useDrag
        { wrapperRef: nodeRef
        , disabled: node.hidden == Just true || not isDraggable
        , nodeId: Just (NodeId props.id)
        , noDragClassName: Just props.noDragClassName
        , handleSelector: node.dragHandle
        , isSelectable
        , nodeClickDistance: fromMaybe 0.0 props.nodeClickDistance
        , autoPanSpeed: Nothing
        , getStoreItems: mkDragStoreItems store
        , onDragStart: Nothing
        , onDragEnd: Nothing
        , onNodeMouseDown: Just \nid ->
            handleNodeClick { id: nid, store, unselect: false, nodeRef }
        }

      moveSelectedNodes <- useMoveSelectedNodes

      let
        hasPointerEvents =
          isSelectable
            || isDraggable
            || isJust props.onClick
            || isJust props.onMouseEnter
            || isJust props.onMouseMove
            || isJust props.onMouseLeave

        inlineDims = getNodeInlineStyleDimensions node
        dims = fromMaybe { width: 0.0, height: 0.0 } (getNodeDimensions node)

        baseStyle :: Foreign
        baseStyle = toForeignStyle
          { zIndex: node.internals.z
          , transform: nodeTransform node.internals.positionAbsolute
          , pointerEvents: if hasPointerEvents then "all" else "none"
          , visibility: if hasDims then "visible" else "hidden"
          }

        dimStyle :: Foreign
        dimStyle = toForeignStyle
          { width: inlineDims.width
          , height: inlineDims.height
          }

        -- Matches upstream `{ ...base, ...node.style, ...inlineDimensions }`:
        -- the user style overrides the base, and inline dimensions override
        -- the user style.
        mergedStyle :: Foreign
        mergedStyle =
          mergeStyles
            (mergeStyles baseStyle (fromMaybe emptyForeign (unsafeToForeign <$> node.style)))
            dimStyle

        -- TS hands each handler `{ ...internals.userNode }`: the consumer's
        -- node, which the boundary copies, rather than the internal one.
        fireMouseHandler :: Maybe (NodeMouseHandler n) -> MouseEvent -> Effect Unit
        fireMouseHandler mCb me = case mCb of
          Just cb -> cb me node.internals.userNode
          Nothing -> pure unit

        onMouseEnterHandler :: EventHandler
        onMouseEnterHandler = handler syntheticEvent \se ->
          fireMouseHandler props.onMouseEnter ((unsafeCoerce se) :: MouseEvent)

        onMouseMoveHandler :: EventHandler
        onMouseMoveHandler = handler syntheticEvent \se ->
          fireMouseHandler props.onMouseMove ((unsafeCoerce se) :: MouseEvent)

        onMouseLeaveHandler :: EventHandler
        onMouseLeaveHandler = handler syntheticEvent \se ->
          fireMouseHandler props.onMouseLeave ((unsafeCoerce se) :: MouseEvent)

        onContextMenuHandler :: EventHandler
        onContextMenuHandler = handler syntheticEvent \se ->
          fireMouseHandler props.onContextMenu ((unsafeCoerce se) :: MouseEvent)

        onDoubleClickHandler :: EventHandler
        onDoubleClickHandler = handler syntheticEvent \se ->
          fireMouseHandler props.onDoubleClick ((unsafeCoerce se) :: MouseEvent)

        onClickHandler :: EventHandler
        onClickHandler = handler syntheticEvent \se -> do
          let me = (unsafeCoerce se) :: MouseEvent
          st <- store.getState
          when
            ( isSelectable
                &&
                  ( not st.selectNodesOnDrag
                      || not isDraggable
                      || st.nodeDragThreshold > 0.0
                  )
            )
            do
              handleNodeClick
                { id: NodeId props.id, store, unselect: false, nodeRef }
          fireMouseHandler props.onClick me

        onKeyDownHandler :: KeyboardEvent -> Effect Unit
        onKeyDownHandler ke = do
          inputFocused <- isInputDOMNode ke
          unless (inputFocused || props.disableKeyboardA11y) do
            let
              k = KE.key ke
              shift = KE.shiftKey ke
            if Array.elem k elementSelectionKeys && isSelectable then
              handleNodeClick
                { id: NodeId props.id
                , store
                , unselect: k == "Escape"
                , nodeRef
                }
            else case Map.lookup k arrowKeyDiffs of
              Just delta
                | isDraggable && node.selected == Just true -> do
                    preventDefault (KE.toEvent ke)
                    moveNodesByArrowKey
                      { id: NodeId props.id
                      , store
                      , key: k
                      , direction: delta
                      , factor: if shift then 4.0 else 1.0
                      , positionAbsolute: node.internals.positionAbsolute
                      , moveSelectedNodes
                      }
              _ -> pure unit

        onKeyDownEventHandler :: EventHandler
        onKeyDownEventHandler = handler syntheticEvent \se ->
          onKeyDownHandler ((unsafeCoerce se) :: KeyboardEvent)

        onFocusHandler :: EventHandler
        onFocusHandler = handler_ do
          unless props.disableKeyboardA11y do
            current <- toMaybe <$> React.readRef nodeRef
            focusVisible <- case current of
              Nothing -> pure false
              Just el -> Element.matches (QuerySelector ":focus-visible") (toElement el)
            when focusVisible do
              st <- store.getState
              when st.autoPanOnNodeFocus do
                let
                  Transform t = st.transform
                  paneRect =
                    { x: 0.0, y: 0.0, width: st.width, height: st.height }
                  visible = getNodesInside
                    [ node ]
                    paneRect
                    st.transform
                    { partially: true, excludeNonSelectable: false }
                when (Array.null visible) do
                  let
                    cx = node.position.x + dims.width / 2.0
                    cy = node.position.y + dims.height / 2.0
                  store.dispatch
                    ( SetCenter cx cy
                        { duration: Nothing
                        , ease: Nothing
                        , interpolate: Nothing
                        , zoom: Just t.scale
                        }
                    )

      pure $
        if node.hidden == Just true then mempty
        else
          div_
            ( spreadOver (map unOpaque node.domAttributes)
            { className: buildNodeClassName
                { nodeType
                , noPanClassName: props.noPanClassName
                , className: fromMaybe "" node.className
                , isDraggable
                , isSelectable
                , isParent: slice.isParent
                , selected: node.selected == Just true
                , dragging
                }
            , ref: nodeRef
            , style: mergedStyle
            , "data-id": props.id
            , "data-testid": "rf__node-" <> props.id
            , onMouseEnter: onMouseEnterHandler
            , onMouseMove: onMouseMoveHandler
            , onMouseLeave: onMouseLeaveHandler
            , onContextMenu: onContextMenuHandler
            , onClick: onClickHandler
            , onDoubleClick: onDoubleClickHandler
            , onKeyDown: if isFocusable then onKeyDownEventHandler else handler_ (pure unit)
            , onFocus: if isFocusable then onFocusHandler else handler_ (pure unit)
            -- TS `tabIndex={isFocusable ? 0 : undefined}` and
            -- `role={node.ariaRole ?? (isFocusable ? 'group' : undefined)}`:
            -- neither attribute is written for a node that cannot take focus.
            , tabIndex: opt (if isFocusable then Just 0 else Nothing)
            , role: opt (case node.ariaRole of
                Just role -> Just role
                Nothing -> if isFocusable then Just "group" else Nothing)
            , "aria-roledescription": "node"
            , "aria-describedby":
                opt
                  ( if props.disableKeyboardA11y then Nothing
                    else Just (ariaNodeDescKey <> "-" <> props.rfId)
                  )
            , "aria-label": opt node.ariaLabel
            }
            )
            [ nodeIdProvider providedId
                [ element userComponent
                    (mkNodeProps node nodeType isSelectable isDraggable isConnectable dragging)
                ]
            ]

