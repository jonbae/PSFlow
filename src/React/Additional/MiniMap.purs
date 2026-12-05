-- | `<MiniMap />` — overview map of the flow with a click/wheel
-- | interaction surface. Mirrors `xyflow/.../MiniMap/MiniMap.tsx`.
module React.Additional.MiniMap
  ( miniMap
  , module React.Types.Component
  -- Public for testing.
  , MMSlice(..)
  , selector
  , buildPanelStyle
  , maskPath
  ) where

import Prelude

import System.Utils.Lookup as Lookup

import System.Utils.Number as JsNumber

import Data.Foldable (for_)
import Data.Maybe (Maybe(..), fromMaybe, isJust)
import Data.Newtype (class Newtype)
import System.Utils.Number (toString) as NumberFormat
import Data.Nullable (Nullable, null, toMaybe, toNullable)
import Effect.Unsafe (unsafePerformEffect)
import Foreign (Foreign, unsafeToForeign)
import Foreign.Object (Object)
import Foreign.Object as Object
import React.Basic (ReactComponent, element)
import React.Basic.Events (handler, handler_, syntheticEvent)
import React.Basic.Hooks (UnsafeReference(..), memo, reactChildrenFromArray, reactComponentWithChildren, readRef, useEffect, useEffectAlways, useMemo, useRef, writeRef)
import React.Basic.Hooks as React
import React.Additional.MiniMap.Nodes (miniMapNodes)
import React.FFI.DOM (path_, svg_, title_)
import React.Hook.Store (UseStoreApi, useStore, useStoreApi)
import React.Portal.Panel (panel)
import React.Types.Component
  ( MiniMapNodeAttribute(..)
  , MiniMapNodeProps
  , MiniMapNodesProps
  , MiniMapProps
  )
import React.Types.Store (ReactFlowState)
import System.Constants (AriaLabelConfig)
import System.Types.Connection (PanelPosition(..))
import System.Types.Geometry
  ( CoordinateExtent
  , Rect
  , Transform(..)
  )
import System.Types.Ids (NodeId(..))
import System.Types.PanZoom (PanZoomInstance)
import System.Utils.General (getBoundsOfRects)
import System.Utils.Graph (getInternalNodesBounds)
import System.XYMinimap (XYMinimapInstance, createXYMinimap)
import Unsafe.Coerce (unsafeCoerce)
import Web.DOM.Element (Element)
import Web.UIEvent.MouseEvent (MouseEvent)

showN :: Number -> String
showN = NumberFormat.toString

-- | The mask's `d`: the padded outer rectangle, then the viewport cut out of
-- | it under `fillRule="evenodd"`. Upstream writes it as a template literal
-- | that breaks across two source lines, so the two subpaths are joined by a
-- | newline and the eight spaces of the second line's indent, and the DOM
-- | carries both.
maskPath :: { x :: Number, y :: Number, width :: Number, height :: Number, offset :: Number } -> Rect -> String
maskPath { x, y, width, height, offset } viewBB =
  "M" <> showN (x - offset) <> "," <> showN (y - offset)
    <> "h" <> showN (width + offset * 2.0)
    <> "v" <> showN (height + offset * 2.0)
    <> "h" <> showN (negate (width + offset * 2.0))
    <> "z\n        M" <> showN viewBB.x <> "," <> showN viewBB.y
    <> "h" <> showN viewBB.width
    <> "v" <> showN viewBB.height
    <> "h" <> showN (negate viewBB.width)
    <> "z"

defaultWidth :: Number
defaultWidth = 200.0

defaultHeight :: Number
defaultHeight = 150.0

-- | Subscribe to the per-frame inputs the minimap viewport math depends
-- | on. Newtype-wrap for `Eq`; the `panZoom`, `translateExtent` and
-- | `ariaLabelConfig` fields use `UnsafeReference` for JS reference
-- | equality, as upstream's `shallow` compares each member with `Object.is`.
newtype MMSlice = MMSlice
  { viewBB :: Rect
  , boundingRect :: Rect
  , rfId :: String
  , panZoom :: UnsafeReference (Maybe PanZoomInstance)
  , translateExtent :: UnsafeReference CoordinateExtent
  , flowWidth :: Number
  , flowHeight :: Number
  , ariaLabelConfig :: UnsafeReference AriaLabelConfig
  }

derive instance newtypeMMSlice :: Newtype MMSlice _
derive newtype instance eqMMSlice :: Eq MMSlice

selector :: forall n e. ReactFlowState n e -> MMSlice
selector s =
  let
    Transform t = s.transform
    viewBB :: Rect
    viewBB =
      { x: -t.tx / t.scale
      , y: -t.ty / t.scale
      , width: s.width / t.scale
      , height: s.height / t.scale
      }
    boundingRect =
      -- TS `s.nodeLookup.size > 0`.
      if not (Lookup.hasEntries s.nodeLookup) then viewBB
      else getBoundsOfRects
        (getInternalNodesBounds s.nodeLookup (Just (\n -> n.hidden /= Just true)))
        viewBB
  in
    MMSlice
      { viewBB
      , boundingRect
      , rfId: s.rfId
      , panZoom: UnsafeReference s.panZoom
      , translateExtent: UnsafeReference s.translateExtent
      , flowWidth: s.width
      , flowHeight: s.height
      , ariaLabelConfig: UnsafeReference s.ariaLabelConfig
      }

-- | Bundle of inputs passed to `XYMinimap.update` whenever any of the
-- | per-render minimap options changes. Derived `Eq` via the simple
-- | fields plus the `CoordinateExtent` newtype (`Eq` already).
newtype UpdateDeps = UpdateDeps
  { pannable :: Boolean
  , zoomable :: Boolean
  , inversePan :: Boolean
  , zoomStep :: Number
  -- React compares upstream's effect dependencies with `Object.is`.
  , translateExtent :: UnsafeReference CoordinateExtent
  , flowWidth :: Number
  , flowHeight :: Number
  }

derive instance newtypeUpdateDeps :: Newtype UpdateDeps _
derive newtype instance eqUpdateDeps :: Eq UpdateDeps

-- | Build the CSS-variable style record for the Panel wrapper. Each
-- | optional prop maps to one `--xy-minimap-*-props` custom property.
buildPanelStyle
  :: Maybe (Object String)
  -> Maybe String
  -> Maybe String
  -> Maybe String
  -> Maybe Number
  -> Maybe String
  -> Maybe String
  -> Maybe Number
  -> Number
  -> Object String
buildPanelStyle userStyle bgColor maskColor maskStrokeColor maskStrokeWidth
  nodeColor nodeStrokeColor nodeStrokeWidth viewScale =
  base
    # maybeInsert "--xy-minimap-background-color-props" bgColor
    # maybeInsert "--xy-minimap-mask-background-color-props" maskColor
    # maybeInsert "--xy-minimap-mask-stroke-color-props" maskStrokeColor
    # maybeInsert "--xy-minimap-mask-stroke-width-props"
        (map (\w -> NumberFormat.toString (w * viewScale)) maskStrokeWidth)
    # maybeInsert "--xy-minimap-node-background-color-props" nodeColor
    # maybeInsert "--xy-minimap-node-stroke-color-props" nodeStrokeColor
    # maybeInsert "--xy-minimap-node-stroke-width-props"
        (map NumberFormat.toString nodeStrokeWidth)
  where
  base = fromMaybe Object.empty userStyle

maybeInsert :: String -> Maybe String -> Object String -> Object String
maybeInsert k mv obj = case mv of
  Nothing -> obj
  Just v -> Object.insert k v obj

miniMap :: forall n. ReactComponent (MiniMapProps n)
miniMap =
  unsafePerformEffect $ memo $ reactComponentWithChildren "MiniMap"
    \(props :: MiniMapProps n) -> React.do
      store <- (useStoreApi :: React.Hook UseStoreApi _)
      MMSlice slice <- useStore selector

      svgRef <- useRef (toNullable Nothing :: Nullable Element)
      viewScaleRef <- useRef 0.0
      instanceRef <- useRef (toNullable Nothing :: Nullable XYMinimapInstance)

      let
        -- TS `(style?.width as number) ?? defaultWidth`: the consumer's own
        -- value, whatever it is, sizes the svg, and the arithmetic reads it
        -- as JavaScript's `/` does.
        styleValue key =
          let fallback = unsafeToForeign (if key == "width" then defaultWidth else defaultHeight)
          in case Object.lookup key =<< props.style of
            Just value -> nullishOr fallback (unsafeToForeign value)
            Nothing -> fallback
        elementWidthAttr = styleValue "width"
        elementHeightAttr = styleValue "height"
        elementWidth = asArithmetic elementWidthAttr
        elementHeight = asArithmetic elementHeightAttr
        scaledWidth = slice.boundingRect.width / elementWidth
        scaledHeight = slice.boundingRect.height / elementHeight
        viewScale = JsNumber.max scaledWidth scaledHeight
        viewWidth = viewScale * elementWidth
        viewHeight = viewScale * elementHeight
        offset = fromMaybe 5.0 props.offsetScale * viewScale
        x = slice.boundingRect.x - (viewWidth - slice.boundingRect.width) / 2.0 - offset
        y = slice.boundingRect.y - (viewHeight - slice.boundingRect.height) / 2.0 - offset
        width = viewWidth + offset * 2.0
        height = viewHeight + offset * 2.0
        labelledBy = "react-flow__minimap-desc-" <> slice.rfId
        UnsafeReference aria = slice.ariaLabelConfig
        -- TS `ariaLabel ?? ariaLabelConfig['minimap.ariaLabel']`, and the
        -- title only when that is truthy.
        ariaText = fromMaybe aria.minimapAriaLabel props.ariaLabel
        pos = fromMaybe BottomRight props.position
        pannable = fromMaybe false props.pannable
        zoomable = fromMaybe false props.zoomable
        inversePan = fromMaybe false props.inversePan
        zoomStep = fromMaybe 1.0 props.zoomStep
        UnsafeReference mPanZoom = slice.panZoom

        deps :: UpdateDeps
        deps = UpdateDeps
          { pannable
          , zoomable
          , inversePan
          , zoomStep
          , translateExtent: slice.translateExtent
          , flowWidth: slice.flowWidth
          , flowHeight: slice.flowHeight
          }

      useEffectAlways do
        writeRef viewScaleRef viewScale
        pure (pure unit)

      -- Mount/destroy effect keyed on the panZoom reference.
      useEffect (UnsafeReference mPanZoom) do
        mSvg <- toMaybe <$> readRef svgRef
        case mSvg, mPanZoom of
          Just svg, Just pz -> do
            inst <- createXYMinimap
              { domNode: svg
              , panZoom: pz
              , getTransform: _.transform <$> store.getState
              , getViewScale: readRef viewScaleRef
              }
            writeRef instanceRef (toNullable (Just inst))
            pure do
              mInst <- toMaybe <$> readRef instanceRef
              for_ mInst _.destroy
              writeRef instanceRef (toNullable Nothing)
          _, _ -> pure (pure unit)

      -- Update effect keyed on the option bundle.
      useEffect deps do
        let
          UpdateDeps d = deps
          UnsafeReference extent = d.translateExtent
        mInst <- toMaybe <$> readRef instanceRef
        for_ mInst \inst -> inst.update
          { translateExtent: extent
          , width: d.flowWidth
          , height: d.flowHeight
          , inversePan: d.inversePan
          , pannable: d.pannable
          , zoomStep: d.zoomStep
          , zoomable: d.zoomable
          }
        pure (pure unit)

      -- TS `onNodeClick ? useCallback(..., []) : undefined`: one handler for
      -- the minimap's life, so that `<MiniMapNodes />`, a `memo`, sees the
      -- same one on each render. Like upstream's, it calls the `onNodeClick`
      -- the minimap first had. Upstream's hook count changes when
      -- `onNodeClick` comes or goes, which React throws on; ps-flow makes the
      -- handler again instead.
      onNodeClickHandler <- useMemo (isJust props.onNodeClick) \_ ->
        props.onNodeClick <#> \cb me nid -> do
          st <- store.getState
          case Lookup.get (NodeId nid) st.nodeLookup of
            Nothing -> pure unit
            Just internal -> cb me (unsafeCoerce internal)

      let
        onSvgClick = case props.onClick of
          Nothing -> handler_ (pure unit)
          Just cb -> handler syntheticEvent \e -> do
            mInst <- toMaybe <$> readRef instanceRef
            case mInst of
              Nothing -> pure unit
              Just inst -> do
                mSvg <- toMaybe <$> readRef svgRef
                case mSvg of
                  Nothing -> pure unit
                  Just svg -> do
                    pos' <- inst.pointer svg (unsafeCoerce e)
                    cb (unsafeCoerce e :: MouseEvent) pos'

        nodesElement = element miniMapNodes
          { nodeColor: props.nodeColor
          , nodeStrokeColor: props.nodeStrokeColor
          , nodeClassName: props.nodeClassName
          , nodeBorderRadius: fromMaybe 5.0 props.nodeBorderRadius
          , nodeStrokeWidth: props.nodeStrokeWidth
          , nodeComponent: props.nodeComponent
          , onClick: onNodeClickHandler
          }

        maskRect =
          path_
            { className: "react-flow__minimap-mask"
            , d: maskPath { x, y, width, height, offset } slice.viewBB
            , fillRule: "evenodd"
            , pointerEvents: "none"
            }
            []

        titleEl =
          if ariaText == "" then mempty
          else title_ { id: labelledBy } [ unsafeCoerce ariaText ]

        -- Upstream's `MiniMapProps` admits `children` from `HTMLAttributes`,
        -- and its component neither destructures nor spreads them, so a
        -- minimap draws none.
        svgChildren =
          [ titleEl, nodesElement, maskRect ]

        viewBoxStr = showN x <> " " <> showN y <> " " <> showN width <> " " <> showN height

        panelStyle = buildPanelStyle props.style props.bgColor props.maskColor
          props.maskStrokeColor props.maskStrokeWidth
          (maybeNodeColorString props.nodeColor)
          (maybeNodeColorString props.nodeStrokeColor)
          props.nodeStrokeWidth
          viewScale

        userPanelClass = fromMaybe "" props.className
        panelClassName = "react-flow__minimap"
          <> (if userPanelClass == "" then "" else " " <> userPanelClass)

        svgEl = svg_
          { width: elementWidthAttr
          , height: elementHeightAttr
          , viewBox: viewBoxStr
          , className: "react-flow__minimap-svg"
          , role: "img"
          , "aria-labelledby": labelledBy
          , ref: svgRef
          , onClick: onSvgClick
          }
          svgChildren

      pure $ element panel
        { position: pos
        , className: Just panelClassName
        , style: Just panelStyle
        , "aria-label": Nothing
        , "data-testid": Just "rf__minimap"
        , "data-message": Nothing
        , children: reactChildrenFromArray [ svgEl ]
        , innerRef: null
        , restAttributes: Nothing
        }

-- | TS `typeof nodeColor === 'string' ? nodeColor : undefined`: a string
-- | `nodeColor` or `nodeStrokeColor` also sets its CSS variable.
maybeNodeColorString :: forall n. Maybe (MiniMapNodeAttribute n) -> Maybe String
maybeNodeColorString = case _ of
  Just (AttributeValue value) -> Just value
  _ -> Nothing

foreign import nullishOr :: Foreign -> Foreign -> Foreign
foreign import asArithmetic :: Foreign -> Number
