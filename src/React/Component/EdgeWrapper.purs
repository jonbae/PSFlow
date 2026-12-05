-- | `<EdgeWrapper />` — the per-edge React wrapper. Mirrors
-- | `xyflow/packages/react/src/components/EdgeWrapper/index.tsx`.
-- |
-- | Responsibilities:
-- |
-- |   1. Project the current edge from the store via `useStore`, with
-- |      `defaultEdgeOptions` merged on top.
-- |   2. Resolve the user-supplied edge component from
-- |      `props.edgeTypes` with fallback to `builtinEdgeTypes`. On
-- |      miss, fire `onError "011"` and substitute the consumer's own
-- |      `default` edge type, or the built-in `bezierEdgeInternal`
-- |      without one.
-- |   3. Compute the endpoint coordinates and z-index via a second
-- |      `useStore` selector (so the wrapper only re-renders when the
-- |      relevant primitives actually move).
-- |   4. Render an SVG `<svg><g>` with the standard `react-flow__edge*`
-- |      class names, a11y attributes, and per-edge event handlers.
-- |      Conditionally renders the user edge body and
-- |      `<EdgeUpdateAnchors>` (when reconnect is enabled).
-- |
-- | **Fidelity notes.**
-- |   * `memo` is applied to the public export. The default `Object.is`
-- |     equality won't actually skip renders for record props
-- |     (records are freshly allocated each call); this matches the
-- |     existing `React.Handle` / built-in edge port idiom.
-- |   * The `<g>` carries a `useRef` of its own, which deselecting the
-- |     edge blurs. It is **not** a `forwardRef` and TS's is not either:
-- |     `EdgeWrapper` is internal, nothing hands it a ref, and the note
-- |     that used to stand here called it a deferred `forwardRef` and
-- |     pointed at `Handle.purs`. The real gap was the ref itself —
-- |     there was none, so neither of TS's two `edgeRef.current?.blur()`
-- |     calls had anything to call, and a deselected edge kept the focus
-- |     ring and the keyboard. See [#27](https://github.com/jonbae/PSFlow/issues/27).
-- |   * `edge.focusable`, `edge.reconnectable`, `edge.ariaRole` and
-- |     `edge.domAttributes` are read as upstream reads them: the first two
-- |     override the flow-wide flags only when present, `role` falls back to
-- |     "group" or "img", and the attribute bag is spread last onto `<g>`.
-- |   * The component resolution lookup uses the `unsafePerformEffect`
-- |     pattern: a fresh resolution happens each render, and the
-- |     `onError` callback fires on every miss. Acceptable because
-- |     `nodeTypes`/`edgeTypes` are expected to be stable references.
module React.Component.EdgeWrapper
  ( applyDefaults
  , edgeWrapper
  ) where

import Prelude

import System.Utils.AsWritten (absent) as AsWritten

import System.Utils.Lookup as Lookup

import Data.Array (elem) as Array
import Data.Foldable (for_)
import Data.Function.Uncurried (runFn3)
import Data.Maybe (Maybe(..), fromMaybe, isNothing)
import Data.Nullable (Nullable, toMaybe, toNullable)
import Data.Tuple.Nested ((/\))
import Effect (Effect)
import Effect.Unsafe (unsafePerformEffect)
import Foreign (Foreign)
import Foreign.Object (Object)
import Foreign.Object (lookup) as Object
import React.Basic (JSX, ReactComponent, element)
import React.Basic.Events (EventHandler, handler, handler_, syntheticEvent)
import React.Basic.Hooks (UnsafeReference(..), memo, reactComponent, readRef, useRef, useState)
import React.Basic.Hooks as React
import React.Component.EdgeWrapper.UpdateAnchors (edgeUpdateAnchors)
import React.Component.EdgeWrapper.Util (EdgePositionSlice, builtinEdgeTypes, nullPosition)
import React.Container.A11yDescriptions (ariaEdgeDescKey)
import React.Edge.Bezier (bezierEdgeInternal)
import React.FFI.DOM (blurElement, g_, opt, spreadOver)
import React.Hook.Store (UseStoreApi, useStore, useStoreApi)
import React.Store.Action (Action(..))
import React.Store.Partial (partial)
import React.Types.Edges
  ( DefaultEdgeOptions
  , Edge
  , EdgeMouseHandler
  , EdgeProps
  , EdgeTypesMap
  , EdgeWrapperProps
  , ReconnectHandleType(..)
  )
import React.Types.Store (ReactFlowState)
import System.Constants (ErrorCode(..), elementSelectionKeys, errorMessage)
import System.Types.Edge (EdgeAriaLabel(..), EdgeMarkerType, EdgeReconnectable(..), edgeOwnsKey, rememberMergedEdge)
import System.Types.Opaque (unOpaque)
import System.Types.Geometry (Position)
import Data.Newtype (unwrap)
import System.Types.Ids (NodeId(..))
import System.Types.Node (OnError)
import System.Utils.Edges.General (getElevatedEdgeZIndex)
import System.Utils.Edges.Positions (EdgePositionResult(..), edgePosition)
import System.Utils.Marker (getMarkerId)
import Unsafe.Coerce (unsafeCoerce)
import Web.DOM.Element (Element)
import Web.UIEvent.KeyboardEvent (KeyboardEvent)
import Web.UIEvent.KeyboardEvent (key) as KE
import Web.UIEvent.MouseEvent (MouseEvent)

-- | Tag-wrapped `React.createElement('svg', …)`. Lives next door in
-- | `EdgeWrapper.js`; defined locally because `React.FFI.DOM` doesn't
-- | export an `svg_` and we want the per-edge `zIndex` style applied
-- | on the outer SVG element.
foreign import svg_ :: forall p. Record p -> Array JSX -> JSX

-- ----------------------------------------------------------------------------
-- Slices and helpers
-- ----------------------------------------------------------------------------

type EdgeSlice e =
  { edge :: UnsafeReference (Edge e)
  , defaultEdgeOptions :: UnsafeReference (Maybe (DefaultEdgeOptions e))
  }

selectEdgeSlice
  :: forall n e. String -> ReactFlowState n e -> EdgeSlice e
selectEdgeSlice edgeId state =
  { edge: UnsafeReference case Lookup.get edgeId state.edgeLookup, state.defaultEdgeOptions of
      Just edge, _ -> edge
      -- TS `s.edgeLookup.get(id)!`, then `edge.type`: an edge `edges` names
      -- that the lookup lacks, such as one a consumer wrote into `edges`
      -- alone, throws a `TypeError` where the wrapper first reads it.
      Nothing, Nothing -> AsWritten.absent
      Nothing, Just _ -> placeholderEdge edgeId
  , defaultEdgeOptions: UnsafeReference state.defaultEdgeOptions
  }

-- | What the wrapper reads for an edge the lookup lacks when the store has
-- | `defaultEdgeOptions`: TS spreads them over `undefined`, which is an edge
-- | without a source or a target, and draws nothing. The `hidden: true`
-- | flag skips the render path.
placeholderEdge :: forall e. String -> Edge e
placeholderEdge edgeId =
  { id: edgeId
  , edgeType: Nothing
  , source: NodeId ""
  , target: NodeId ""
  , sourceHandle: Nothing
  , targetHandle: Nothing
  , animated: Nothing
  , hidden: Just true
  , deletable: Nothing
  , selectable: Nothing
  , data: Nothing
  , selected: Nothing
  , markerStart: Nothing
  , markerEnd: Nothing
  , zIndex: Nothing
  , label: Nothing
  , ariaLabel: Nothing
  , interactionWidth: Nothing
  , className: Nothing
  , style: Nothing
  , focusable: Nothing
  , reconnectable: Nothing
  , ariaRole: Nothing
  , domAttributes: Nothing
  , labelStyle: Nothing
  , labelShowBg: Nothing
  , labelBgStyle: Nothing
  , labelBgPadding: Nothing
  , labelBgBorderRadius: Nothing
  , pathOptions: Nothing
  }

-- | TS `edge = { ...defaultEdgeOptions, ...edge }`. JavaScript options use
-- | their full-object boundary conversion; the typed fallback merges the 23
-- | modeled members for PureScript options. A member the edge holds wins. A
-- | member the edge's own object has as a key holding `undefined` wins too, because the spread
-- | copies that `undefined` over the default; `edgeOwnsKey` reads the key
-- | off the consumer's object, since a decoded `Nothing` cannot tell the two
-- | absences apart. Only a member the edge does not have inherits. The merged
-- | record keeps the spread of the consumer's two objects beside it, so a
-- | handler handed this edge reads every key the consumer gave.
applyDefaults
  :: forall e
   . Maybe (DefaultEdgeOptions e)
  -> Edge e
  -> Edge e
applyDefaults Nothing edge = edge
applyDefaults (Just defaults) edge = runFn3 rememberMergedEdge defaults edge $
  edge
    { edgeType = from "type" edge.edgeType defaults.edgeType
    , animated = from "animated" edge.animated defaults.animated
    , hidden = from "hidden" edge.hidden defaults.hidden
    , deletable = from "deletable" edge.deletable defaults.deletable
    , selectable = from "selectable" edge.selectable defaults.selectable
    , data = from "data" edge.data defaults.data
    , markerStart = from "markerStart" edge.markerStart defaults.markerStart
    , markerEnd = from "markerEnd" edge.markerEnd defaults.markerEnd
    , zIndex = from "zIndex" edge.zIndex defaults.zIndex
    , ariaLabel = from "ariaLabel" edge.ariaLabel defaults.ariaLabel
    , interactionWidth = from "interactionWidth" edge.interactionWidth defaults.interactionWidth
    , label = from "label" edge.label defaults.label
    , labelStyle = from "labelStyle" edge.labelStyle defaults.labelStyle
    , labelShowBg = from "labelShowBg" edge.labelShowBg defaults.labelShowBg
    , labelBgStyle = from "labelBgStyle" edge.labelBgStyle defaults.labelBgStyle
    , labelBgPadding = from "labelBgPadding" edge.labelBgPadding defaults.labelBgPadding
    , labelBgBorderRadius =
        from "labelBgBorderRadius" edge.labelBgBorderRadius defaults.labelBgBorderRadius
    , style = from "style" edge.style defaults.style
    , className = from "className" edge.className defaults.className
    , reconnectable = from "reconnectable" edge.reconnectable defaults.reconnectable
    , focusable = from "focusable" edge.focusable defaults.focusable
    , ariaRole = from "ariaRole" edge.ariaRole defaults.ariaRole
    , domAttributes = from "domAttributes" edge.domAttributes defaults.domAttributes
    }
  where
  from :: forall a. String -> Maybe a -> Maybe a -> Maybe a
  from _ (Just own) _ = Just own
  from key Nothing inherited
    | edgeOwnsKey key edge = Nothing
    | otherwise = inherited

-- | Upstream's selector calls `getEdgePosition({ …, onError })`, which
-- | reports a missing handle as error 008 each time the selector runs; this
-- | one reports it through the same `onError` from the same place. Endpoints,
-- | handles, selection and z-index come from the edge after merging defaults.
selectEdgePosition
  :: forall n e
   . Maybe OnError
  -> String
  -> Edge e
  -> ReactFlowState n e
  -> EdgePositionSlice
selectEdgePosition onError edgeId edge state =
  case Lookup.get edge.source state.nodeLookup,
    Lookup.get edge.target state.nodeLookup of
    Just src, Just tgt ->
      let
        z = getElevatedEdgeZIndex
          { selected: edge.selected == Just true
          , zIndex: fromMaybe 0 edge.zIndex
          , sourceNode: src
          , targetNode: tgt
          , elevateOnSelect: state.elevateEdgesOnSelect
          , zIndexMode: state.zIndexMode
          }
        resolved = edgePosition
          { id: edgeId
          , sourceNode: src
          , targetNode: tgt
          , sourceHandle: edge.sourceHandle
          , targetHandle: edge.targetHandle
          , connectionMode: state.connectionMode
          }
      in
        case resolved of
          Positioned p ->
            { zIndex: z
            , sourceX: Just p.sourceX
            , sourceY: Just p.sourceY
            , targetX: Just p.targetX
            , targetY: Just p.targetY
            , sourcePosition: Just p.sourcePosition
            , targetPosition: Just p.targetPosition
            }
          MissingHandle handleType -> unsafePerformEffect do
            for_ onError \cb ->
              cb "008"
                ( errorMessage $ E008 handleType
                    { id: edgeId, sourceHandle: edge.sourceHandle, targetHandle: edge.targetHandle }
                )
            pure (nullPosition { zIndex = z })
          NodesNotInitialized -> nullPosition { zIndex = z }
    _, _ -> nullPosition { zIndex = fromMaybe 0 edge.zIndex }

edgeTypesAsObject
  :: Maybe EdgeTypesMap
  -> Object (ReactComponent (EdgeProps Foreign))
edgeTypesAsObject = case _ of
  Nothing -> emptyObject
  Just t -> unsafeCoerce t
  where
  emptyObject :: Object (ReactComponent (EdgeProps Foreign))
  emptyObject = unsafeCoerce ({} :: {})

-- | Resolve `edgeTypes?.[edgeType] || builtinEdgeTypes[edgeType]`.
-- | Reports `error011` to `onError` on substitution.
resolveEdgeComponent
  :: Maybe EdgeTypesMap
  -> Maybe OnError
  -> String
  -> Effect { edgeType :: String, component :: ReactComponent (EdgeProps Foreign) }
resolveEdgeComponent mTypes mOnError edgeType = do
  let
    typesObj = edgeTypesAsObject mTypes
  case Object.lookup edgeType typesObj of
    Just c -> pure { edgeType, component: c }
    Nothing -> case Object.lookup edgeType builtinEdgeTypes of
      Just c -> pure { edgeType, component: c }
      Nothing -> do
        for_ mOnError \cb -> cb "011" (errorMessage (E011 edgeType))
        -- TS `edgeTypes?.['default'] || builtinEdgeTypes.default`: the
        -- consumer's own default edge type wins over the built-in one.
        pure
          { edgeType: "default"
          , component: case Object.lookup "default" typesObj of
              Just c -> c
              Nothing -> (unsafeCoerce bezierEdgeInternal) :: ReactComponent (EdgeProps Foreign)
          }

-- | TS `cc(['react-flow__edge', `react-flow__edge-${type}`, edge.className,
-- | noPanClassName, …flags])`.
buildEdgeClassName
  :: { edgeType :: String
     , noPanClassName :: String
     , selected :: Boolean
     , animated :: Boolean
     , selectable :: Boolean
     , inactive :: Boolean
     , updating :: Boolean
     , className :: String
     }
  -> String
buildEdgeClassName p = joinSpace
  [ "react-flow__edge"
  , "react-flow__edge-" <> p.edgeType
  , p.className
  , p.noPanClassName
  , if p.selected then "selected" else ""
  , if p.animated then "animated" else ""
  , if p.inactive then "inactive" else ""
  , if p.updating then "updating" else ""
  , if p.selectable then "selectable" else ""
  ]

-- | Concatenate the non-empty entries of `xs` with single-space
-- | separators. Mirrors `classcat`'s output.
foreign import joinSpace :: Array String -> String

mkEdgeProps
  :: forall e
   . Edge e
  -> Boolean
  -> Number
  -> Number
  -> Number
  -> Number
  -> Position
  -> Position
  -> Maybe String
  -> Maybe String
  -> EdgeProps Foreign
mkEdgeProps edge isSelectable sx sy tx ty sp tp mStart mEnd =
  { id: edge.id
  , type: edge.edgeType
  , animated: edge.animated
  , data: (unsafeCoerce edge.data) :: Maybe Foreign
  -- Thread the per-edge `style` (`Maybe (Object String)`) through to the
  -- `.react-flow__edge-path` via `BaseEdge`'s `style`. The opaque `Style` and
  -- `Object String` share a runtime rep (a plain CSS-prop object), so coerce.
  , style: unsafeCoerce edge.style
  , selected: edge.selected
  , source: unwrap edge.source
  , target: unwrap edge.target
  -- TS: `selectable={isSelectable}` and `deletable={edge.deletable ?? true}`.
  , selectable: Just isSelectable
  , deletable: Just (fromMaybe true edge.deletable)
  , sourceX: sx
  , sourceY: sy
  , targetX: tx
  , targetY: ty
  , sourcePosition: sp
  , targetPosition: tp
  , label: edge.label
  -- `Object String` and the opaque `Style` share a runtime representation,
  -- as `style` above does.
  , labelStyle: unsafeCoerce edge.labelStyle
  , labelShowBg: edge.labelShowBg
  , labelBgStyle: unsafeCoerce edge.labelBgStyle
  , labelBgPadding: edge.labelBgPadding
  , labelBgBorderRadius: edge.labelBgBorderRadius
  , sourceHandleId: edge.sourceHandle
  , targetHandleId: edge.targetHandle
  , markerStart: mStart
  , markerEnd: mEnd
  -- TS `'pathOptions' in edge ? edge.pathOptions : undefined`. The union
  -- record holds every member the three built-in variants read, so each
  -- variant's narrower record is a view of it.
  , pathOptions: unsafeCoerce edge.pathOptions
  , interactionWidth: edge.interactionWidth
  }

markerUrl :: EdgeMarkerType -> Maybe String -> String
markerUrl m rfId = "url('#" <> getMarkerId (Just m) rfId <> "')"

-- ----------------------------------------------------------------------------
-- The component
-- ----------------------------------------------------------------------------

edgeWrapper :: forall n e. ReactComponent (EdgeWrapperProps n e)
edgeWrapper =
  unsafePerformEffect $ memo $ reactComponent "EdgeWrapper"
    \(props :: EdgeWrapperProps n e) -> React.do
      slice <- useStore (selectEdgeSlice props.id)
      let
        UnsafeReference edgeFromStore = slice.edge
        UnsafeReference defaultOpts = slice.defaultEdgeOptions
        edge = applyDefaults defaultOpts edgeFromStore
        edgeTypeInit = fromMaybe "default" edge.edgeType
        resolved = unsafePerformEffect
          (resolveEdgeComponent props.edgeTypes props.onError edgeTypeInit)
        edgeType = resolved.edgeType
        edgeComponent = resolved.component

      store <- (useStoreApi :: React.Hook UseStoreApi _)
      -- The edge's own `<g>`, so deselecting it can take focus off it. Not a
      -- ref handed down from a parent: TS's `EdgeWrapper` is a plain component
      -- holding a `useRef` of its own, and this mirrors that.
      edgeRef <- useRef (toNullable Nothing :: Nullable Element)
      updateHover /\ setUpdateHover <- useState false
      reconnecting /\ setReconnecting <- useState false

      -- TS's selector is a `useCallback` over the edge's endpoints, handles,
      -- selection and z-index, and not over `onError`, so it reports
      -- through the `onError` of the render that built it: the store's
      -- default until the endpoints change, even once a consumer's handler
      -- is installed.
      positionSelector <-
        React.useMemo
          ( edge.source /\ edge.target /\ edge.sourceHandle /\ edge.targetHandle
              /\ edge.selected
              /\ edge.zIndex
          )
          \_ -> selectEdgePosition props.onError props.id edge
      positionSlice <- useStore positionSelector

      let
        -- TS: `!!(edge.focusable || (edgesFocusable && typeof edge.focusable === 'undefined'))`.
        isFocusable = fromMaybe false edge.focusable
          || (props.edgesFocusable && isNothing edge.focusable)

        -- TS: `typeof onReconnect !== 'undefined' && (edge.reconnectable ||
        -- (edgesReconnectable && typeof edge.reconnectable === 'undefined'))`.
        -- A handle type is truthy and passes through as itself; an edge's
        -- `false` falls to the flag clause, whose `undefined` test fails.
        isReconnectable :: Maybe ReconnectHandleType
        isReconnectable = case props.onReconnect of
          Nothing -> Nothing
          Just _ -> case edge.reconnectable of
            Just (ReconnectableFlag true) -> Just ReconnectAny
            Just (ReconnectableEnd end) -> Just (ReconnectOnly end)
            Just (ReconnectableFlag false) -> Nothing
            Nothing -> if props.edgesReconnectable then Just ReconnectAny else Nothing

        -- TS: `edge.selectable || (elementsSelectable && edge.selectable === undefined)`.
        -- An explicit `selectable: false` wins over the global `elementsSelectable`
        -- default; only an *absent* `selectable` inherits it.
        isSelectable = fromMaybe false edge.selectable
          || (props.elementsSelectable && isNothing edge.selectable)

        markerStartUrl = case edge.markerStart of
          Just m -> Just (markerUrl m props.rfId)
          Nothing -> Nothing
        markerEndUrl = case edge.markerEnd of
          Just m -> Just (markerUrl m props.rfId)
          Nothing -> Nothing

        hide = edge.hidden == Just true
          || isNothing positionSlice.sourceX
          || isNothing positionSlice.sourceY
          || isNothing positionSlice.targetX
          || isNothing positionSlice.targetY

        -- TS spells this `edgeRef.current?.blur()`, at both of the call sites
        -- below. Deselecting an edge leaves the browser's focus on its `<g>`,
        -- so without this the edge loses its selection and keeps its focus
        -- ring, and the next Escape or Enter still reaches it.
        blurEdge :: Effect Unit
        blurEdge = readRef edgeRef >>= toMaybe >>> flip for_ blurElement

        onClickHandler :: EventHandler
        onClickHandler = handler syntheticEvent \se -> do
          state <- store.getState
          let me = (unsafeCoerce se) :: MouseEvent
          when isSelectable do
            store.dispatch
              (Assign (partial { nodesSelectionActive: false }))
            if edge.selected == Just true && state.multiSelectionActive then do
              store.dispatch
                (UnselectNodesAndEdges { nodes: Nothing, edges: Just [ edge ] })
              blurEdge
            else
              store.dispatch (AddSelectedEdges [ props.id ])
          fireEdgeHandler props.onClick me edge

        onDoubleClickHandler = handler syntheticEvent \se ->
          fireEdgeHandler props.onDoubleClick ((unsafeCoerce se) :: MouseEvent) edge
        onContextMenuHandler = handler syntheticEvent \se ->
          fireEdgeHandler props.onContextMenu ((unsafeCoerce se) :: MouseEvent) edge
        onMouseEnterHandler = handler syntheticEvent \se ->
          fireEdgeHandler props.onMouseEnter ((unsafeCoerce se) :: MouseEvent) edge
        onMouseMoveHandler = handler syntheticEvent \se ->
          fireEdgeHandler props.onMouseMove ((unsafeCoerce se) :: MouseEvent) edge
        onMouseLeaveHandler = handler syntheticEvent \se ->
          fireEdgeHandler props.onMouseLeave ((unsafeCoerce se) :: MouseEvent) edge

        onKeyDownHandler :: EventHandler
        onKeyDownHandler = handler syntheticEvent \se -> do
          let
            ke = (unsafeCoerce se) :: KeyboardEvent
            k = KE.key ke
          when
            ( not (fromMaybe false props.disableKeyboardA11y)
                && Array.elem k elementSelectionKeys
                && isSelectable
            )
            do
              if k == "Escape" then do
                blurEdge
                store.dispatch
                  (UnselectNodesAndEdges { nodes: Nothing, edges: Just [ edge ] })
              else
                store.dispatch (AddSelectedEdges [ props.id ])

      pure $
        if hide then mempty
        else
          svg_
            { style: { zIndex: positionSlice.zIndex } }
            [ g_
                ( spreadOver (map unOpaque edge.domAttributes)
                { className: buildEdgeClassName
                    { edgeType
                    , noPanClassName: props.noPanClassName
                    , selected: fromMaybe false edge.selected
                    , animated: fromMaybe false edge.animated
                    , selectable: isSelectable
                    , inactive: not isSelectable && isNothing props.onClick
                    , updating: updateHover
                    , className: fromMaybe "" edge.className
                    }
                , ref: edgeRef
                , onClick: onClickHandler
                , onDoubleClick: onDoubleClickHandler
                , onContextMenu: onContextMenuHandler
                , onMouseEnter: onMouseEnterHandler
                , onMouseMove: onMouseMoveHandler
                , onMouseLeave: onMouseLeaveHandler
                , onKeyDown: if isFocusable then onKeyDownHandler else handler_ (pure unit)
                -- TS `tabIndex={isFocusable ? 0 : undefined}`.
                , tabIndex: opt (if isFocusable then Just 0 else Nothing)
                -- TS `edge.ariaRole ?? (isFocusable ? 'group' : 'img')`.
                , role: fromMaybe (if isFocusable then "group" else "img") edge.ariaRole
                , "aria-roledescription": "edge"
                , "data-id": props.id
                , "data-testid": "rf__edge-" <> props.id
                -- TS `edge.ariaLabel === null ? undefined : edge.ariaLabel || ...`.
                -- `||` falls back on an empty label as well as an absent one.
                , "aria-label":
                    opt case edge.ariaLabel of
                      Just AriaLabelOff -> Nothing
                      Just (AriaLabel label) | label /= "" -> Just label
                      _ -> Just ("Edge from " <> unwrap edge.source <> " to " <> unwrap edge.target)
                -- TS builds the id with a template literal, which spells an
                -- absent `rfId` as "undefined".
                , "aria-describedby":
                    opt
                      ( if isFocusable then Just (ariaEdgeDescKey <> "-" <> fromMaybe "undefined" props.rfId)
                        else Nothing
                      )
                }
                )
                ( case positionSlice.sourceX,
                    positionSlice.sourceY,
                    positionSlice.targetX,
                    positionSlice.targetY,
                    positionSlice.sourcePosition,
                    positionSlice.targetPosition of
                    Just sx, Just sy, Just tx, Just ty, Just sp, Just tp ->
                      let
                        edgeBody :: JSX
                        edgeBody =
                          if reconnecting then mempty
                          else element edgeComponent
                            (mkEdgeProps edge isSelectable sx sy tx ty sp tp markerStartUrl markerEndUrl)
                        anchors :: JSX
                        anchors = case isReconnectable of
                          Just rh -> element edgeUpdateAnchors
                            { edge
                            , isReconnectable: rh
                            , reconnectRadius: props.reconnectRadius
                            , onReconnect: props.onReconnect
                            , onReconnectStart: props.onReconnectStart
                            , onReconnectEnd: props.onReconnectEnd
                            , sourceX: sx
                            , sourceY: sy
                            , targetX: tx
                            , targetY: ty
                            , sourcePosition: sp
                            , targetPosition: tp
                            , setUpdateHover: \b -> setUpdateHover (const b)
                            , setReconnecting: \b -> setReconnecting (const b)
                            }
                          Nothing -> mempty
                      in
                        [ edgeBody, anchors ]
                    _, _, _, _, _, _ -> []
                )
            ]

fireEdgeHandler
  :: forall e
   . Maybe (EdgeMouseHandler e)
  -> MouseEvent
  -> Edge e
  -> Effect Unit
fireEdgeHandler mCb me edge = case mCb of
  Just cb -> cb me edge
  Nothing -> pure unit
