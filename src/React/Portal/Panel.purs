-- | `<Panel />` — the nine-position overlay div used by Controls,
-- | MiniMap, Attribution, and any user-supplied UI panel. Mirrors
-- | `xyflow/packages/react/src/components/Panel/index.tsx`.
-- |
-- | Despite living under `React.Portal.*` (where it's grouped with the
-- | true portal components), Panel is not a React portal — it is a
-- | regular `<div>` with absolute positioning. The grouping comes from
-- | the TS source, where Panel sits next to EdgeLabelRenderer and
-- | ViewportPortal as one of the "overlay primitives".
module React.Portal.Panel
  ( panel
  , panelPositionClasses
  ) where

import Prelude

import Data.Maybe (Maybe(..), fromMaybe)
import Effect.Unsafe (unsafePerformEffect)
import React.Basic (ReactComponent)
import React.Basic.Hooks (memo, reactChildrenToArray, reactComponentWithChildren)
import Foreign (unsafeToForeign)
import React.FFI.DOM (div_, opt, spreadOver, spreadUnder)
import React.Types.Component (PanelProps)
import System.Types.Connection (PanelPosition(..))
import Unsafe.Coerce (unsafeCoerce)

panelPositionClasses :: PanelPosition -> String
panelPositionClasses = case _ of
  TopLeft -> "top left"
  TopCenter -> "top center"
  TopRight -> "top right"
  BottomLeft -> "bottom left"
  BottomCenter -> "bottom center"
  BottomRight -> "bottom right"
  CenterLeft -> "center left"
  CenterRight -> "center right"

panel :: ReactComponent PanelProps
panel =
  unsafePerformEffect $ memo $ reactComponentWithChildren "Panel"
    \(props :: PanelProps) ->
      let
        -- Upstream's `cc(['react-flow__panel', className, ...positionClasses])`:
        -- the caller's class goes before the position, and an empty one is
        -- skipped.
        userClass = fromMaybe "" props.className
        className = "react-flow__panel"
          <> (if userClass == "" then "" else " " <> userClass)
          <> " "
          <> panelPositionClasses props.position
      in
        -- TS `<div className style ref {...rest}>`. The three attributes
        -- ps-flow names are upstream's rest too: from JavaScript,
        -- `restAttributes` keeps them in the consumer's place, and a caller
        -- inside ps-flow writes them in the order upstream's callers do —
        -- `<Controls />` passes `data-testid` and then `aria-label`.
        pure $ div_
          ( spreadUnder
              ( Just
                  ( unsafeCoerce
                      ( spreadOver (map unsafeToForeign props.restAttributes)
                          { className
                          , style: opt props.style
                          -- Straight through, `null` included: React reads a
                          -- null ref as no ref, which is exactly what the
                          -- caller who passed none meant.
                          , ref: props.innerRef
                          }
                      )
                  )
              )
              { "data-testid": opt props."data-testid"
              , "aria-label": opt props."aria-label"
              , "data-message": opt props."data-message"
              }
          )
          (reactChildrenToArray props.children)
