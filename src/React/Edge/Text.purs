-- | The `<EdgeText />` helper. Renders the measured label group used inside
-- | `<BaseEdge />`, mirroring
-- | `xyflow/packages/react/src/components/Edges/EdgeText.tsx`.
-- |
-- | `labelBgPadding` remains `{ x, y }` (matching PSFlow's existing
-- | `EdgeTextProps` scaffold) rather than TS's `[number, number]`.
module React.Edge.Text
  ( edgeText
  , labelShown
  , labelTransform
  ) where

import Prelude

import Data.Foldable (for_)
import Data.Maybe (Maybe(..), fromMaybe)
import System.Utils.Number (toString) as NumberFormat
import Data.Nullable (Nullable, toMaybe, toNullable)
import Data.Tuple.Nested ((/\))
import Effect (Effect)
import Effect.Unsafe (unsafePerformEffect)
import Foreign (Foreign, unsafeToForeign)
import React.Basic (JSX, ReactComponent)
import React.Basic.Hooks (reactChildrenToArray, reactComponentWithChildren, readRef, useEffect, useRef, useState)
import React.Basic.Hooks as React
import React.FFI.DOM (g_, opt, rect_, spreadOver, text_, textContent)
import React.Types.Edges (EdgeTextProps)

defaultPadding :: { x :: Number, y :: Number }
defaultPadding = { x: 2.0, y: 4.0 }

type TextBBox =
  { x :: Number
  , y :: Number
  , width :: Number
  , height :: Number
  }

initialBBox :: TextBBox
initialBBox = { x: 1.0, y: 0.0, width: 0.0, height: 0.0 }

-- | Whether upstream draws a label at all: `if (!label) return null`.
foreign import labelShown :: String -> Boolean

foreign import measureText :: Foreign -> Effect TextBBox

-- | TS `translate(${x - edgeTextBbox.width / 2} ${y - edgeTextBbox.height / 2})`,
-- | centring the label group on `(x, y)`.
labelTransform :: Number -> Number -> Number -> Number -> String
labelTransform x y width height =
  "translate("
    <> NumberFormat.toString (x - width / 2.0)
    <> " "
    <> NumberFormat.toString (y - height / 2.0)
    <> ")"

edgeText :: ReactComponent EdgeTextProps
edgeText = unsafePerformEffect $ reactComponentWithChildren "EdgeText" \(props :: EdgeTextProps) -> React.do
  bbox /\ setBBox <- useState initialBBox
  textRef <- useRef (toNullable Nothing :: Nullable Foreign)

  useEffect props.label do
    mText <- toMaybe <$> readRef textRef
    for_ mText \text -> do
      measured <- measureText text
      setBBox (const measured)
    pure (pure unit)

  pure case props.label of
    Just lbl | labelShown lbl ->
      let
        pad = fromMaybe defaultPadding props.labelBgPadding
        showBg = fromMaybe true props.labelShowBg
        bgRadius = fromMaybe 2.0 props.labelBgBorderRadius
        transform = labelTransform props.x props.y bbox.width bbox.height
        bg :: JSX
        bg
          | showBg = rect_
              { width: bbox.width + 2.0 * pad.x
              , x: -pad.x
              , y: -pad.y
              , height: bbox.height + 2.0 * pad.y
              , className: "react-flow__edge-textbg"
              , style: opt props.labelBgStyle
              , rx: bgRadius
              , ry: bgRadius
              }
              []
          | otherwise = mempty
        labelText :: JSX
        labelText = text_
          { className: "react-flow__edge-text"
          , y: bbox.height / 2.0
          , dy: "0.3em"
          , ref: textRef
          , style: opt props.labelStyle
          }
          [ textContent lbl ]
      in
        -- TS `<g transform className visibility {...rest}>`, with the
        -- consumer's class after the wrapper's, skipped when empty, as `cc`
        -- skips it, and the children after the text.
        g_
          ( spreadOver (map unsafeToForeign props.restAttributes)
              { transform
              , className: case props.className of
                  Just c | c /= "" -> "react-flow__edge-textwrapper " <> c
                  _ -> "react-flow__edge-textwrapper"
              , visibility: if bbox.width == 0.0 then "hidden" else "visible"
              }
          )
          ([ bg, labelText ] <> reactChildrenToArray props.children)
    _ -> mempty
