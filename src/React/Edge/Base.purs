-- | The `<BaseEdge />` component — shared rendering for every built-in
-- | edge variant. Mirrors
-- | `xyflow/packages/react/src/components/Edges/BaseEdge.tsx`.
-- |
-- | Renders an SVG `<path>` for the visible stroke, an invisible
-- | interaction `<path>` with `stroke-opacity=0` and a wide
-- | `interactionWidth` for hit-testing, and (when `label` is present and
-- | `labelX`/`labelY` are supplied) an `<EdgeText>` group. The visible path
-- | also carries `pathAttributes`, spread underneath the attributes this
-- | component sets, as upstream spreads the props it doesn't destructure.
-- |
-- | Wrapped in `memo` so identical-prop re-renders are skipped, matching
-- | TS.
module React.Edge.Base
  ( baseEdge
  ) where

import Prelude

import Data.Maybe (Maybe(..), fromMaybe)
import Effect.Unsafe (unsafePerformEffect)
import React.Basic (JSX, ReactComponent, element)
import React.Basic.Hooks (memo, reactChildrenFromArray, reactComponent)
import React.Edge.Text (edgeText, labelShown)
import System.Utils.General (isNumeric)
import React.FFI.DOM (opt, path_, spreadUnder)
import Unsafe.Coerce (unsafeCoerce)
import React.Types.Edges (BaseEdgeProps)

baseEdge :: ReactComponent BaseEdgeProps
baseEdge = unsafePerformEffect $ memo $ reactComponent "BaseEdge" \(props :: BaseEdgeProps) ->
  pure $
    let
      interactionWidth = fromMaybe 20.0 props.interactionWidth
      pathClass = case props.className of
        Just c -> "react-flow__edge-path " <> c
        Nothing -> "react-flow__edge-path"
      mainPath :: JSX
      -- TS `<path {...props} d={path} fill="none" className={…} />`, where
      -- `props` is what its caller passed less the label and path props:
      -- every built-in edge passes `id`, `style`, `markerEnd` and
      -- `markerStart` in that order. A key the rest already has keeps its
      -- place, so from JavaScript, where `pathAttributes` carries the
      -- consumer's props in their order, the element lists them in it. React
      -- writes `style` after every other attribute, wherever it is listed.
      mainPath = path_
        ( spreadUnder
            ( Just
                ( unsafeCoerce
                    ( spreadUnder props.pathAttributes
                        { id: opt props.id
                        , style: opt props.style
                        , markerEnd: opt props.markerEnd
                        , markerStart: opt props.markerStart
                        }
                    )
                )
            )
            { d: props.path
            , fill: "none"
            , className: pathClass
            }
        )
        []
      interactionPath :: JSX
      interactionPath
        | interactionWidth > 0.0 = path_
            { d: props.path
            , fill: "none"
            , strokeOpacity: 0
            , strokeWidth: interactionWidth
            , className: "react-flow__edge-interaction"
            }
            []
        | otherwise = mempty
      label :: JSX
      label = case props.label, props.labelX, props.labelY of
        -- TS `label && isNumeric(labelX) && isNumeric(labelY)`: a falsy
        -- label draws nothing.
        Just shown, Just lx, Just ly | labelShown shown && isNumeric lx && isNumeric ly ->
          element edgeText
            { x: lx
            , y: ly
            , label: props.label
            , labelStyle: props.labelStyle
            , labelShowBg: props.labelShowBg
            , labelBgStyle: props.labelBgStyle
            , labelBgPadding: props.labelBgPadding
            , labelBgBorderRadius: props.labelBgBorderRadius
            , className: Nothing
            , children: reactChildrenFromArray []
            , restAttributes: Nothing
            }
        _, _, _ -> mempty
    in
      mainPath <> interactionPath <> label
