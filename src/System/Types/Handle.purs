module System.Types.Handle
  ( HandleType(..)
  , Handle
  , HandleIdField(..)
  , handleIdString
  , SourceHandle(..)
  , TargetHandle(..)
  , mkSourceHandle
  , mkTargetHandle
  , unSourceHandle
  , unTargetHandle
  , HandleProps
  , defaultHandleProps
  , declaredHandle
  , isDeclaredHandle
  , keepDeclared
  ) where

import Prelude

import Data.Enum (class BoundedEnum, class Enum, Cardinality(..))
import Data.Function.Uncurried (Fn2)
import Data.Enum.Generic (genericFromEnum, genericPred, genericSucc, genericToEnum)
import Data.Generic.Rep (class Generic)
import Data.Maybe (Maybe(..))
import Data.Show.Generic (genericShow)
import System.Types.Geometry (Position(..))
import System.Types.Ids (NodeId)

data HandleType
  = Source
  | Target

derive instance eqHandleType :: Eq HandleType
derive instance ordHandleType :: Ord HandleType
derive instance genericHandleType :: Generic HandleType _

instance showHandleType :: Show HandleType where
  show = genericShow

instance boundedHandleType :: Bounded HandleType where
  bottom = Source
  top = Target

instance enumHandleType :: Enum HandleType where
  succ = genericSucc
  pred = genericPred

instance boundedEnumHandleType :: BoundedEnum HandleType where
  cardinality = Cardinality 2
  toEnum = genericToEnum
  fromEnum = genericFromEnum

-- | A handle's `id`, which upstream types `string | null` and leaves optional.
-- | Each state reaches the consumer as itself. A handle measured from the DOM
-- | without `data-handleid` has `null`, which is what `getAttribute` returns,
-- | and `<Handle />` without an `id` uses `null` too. A handle the consumer
-- | writes in `node.handles` keeps whatever `id` they wrote, including none.
-- |
-- | Upstream's readers treat `null` and no id alike, except where they compare
-- | with `===`, so `Eq` tells them apart. Read the id with `handleIdString`.
data HandleIdField
  = HandleIdUnset
  | HandleIdNull
  | HandleIdSet String

derive instance eqHandleIdField :: Eq HandleIdField
derive instance ordHandleIdField :: Ord HandleIdField
derive instance genericHandleIdField :: Generic HandleIdField _

instance showHandleIdField :: Show HandleIdField where
  show = genericShow

-- | The id, if the handle has one.
handleIdString :: HandleIdField -> Maybe String
handleIdString = case _ of
  HandleIdSet s -> Just s
  _ -> Nothing

-- | The TS field `type` is renamed to `handleType` because `type` is a
-- | PureScript keyword. All other fields match the TS shape.
type Handle =
  { id :: HandleIdField
  , nodeId :: NodeId
  , x :: Number
  , y :: Number
  , position :: Position
  , handleType :: HandleType
  , width :: Number
  , height :: Number
  }

-- | Upstream writes a handle in one of two orders, and copies it only by
-- | spreading, so every copy keeps the order its first object had.
-- | `getHandleBounds` writes a measured handle as `{ id, type, nodeId,
-- | position, x, y, width, height }`, and `parseHandles` writes a handle the
-- | node declares as `{ id, width, height, nodeId, x, y, position, type }`.
-- | `declaredHandle` marks a handle `parseHandles` made, `keepDeclared source
-- | copy` carries the mark to a copy, and `isDeclaredHandle` reads it, so a
-- | handle crosses to JavaScript in its own order.
foreign import declaredHandle :: Handle -> Handle
foreign import isDeclaredHandle :: Handle -> Boolean
foreign import keepDeclared :: Fn2 Handle Handle Handle

-- | A `Handle` whose value-level `handleType` has been verified to be
-- | `Source`. Lets connection-validation signatures encode the
-- | source-vs-target distinction at the type level instead of as a
-- | runtime branch.
newtype SourceHandle = SourceHandle Handle

derive newtype instance eqSourceHandle :: Eq SourceHandle
derive newtype instance showSourceHandle :: Show SourceHandle

-- | A `Handle` whose value-level `handleType` has been verified to be
-- | `Target`.
newtype TargetHandle = TargetHandle Handle

derive newtype instance eqTargetHandle :: Eq TargetHandle
derive newtype instance showTargetHandle :: Show TargetHandle

mkSourceHandle :: Handle -> Maybe SourceHandle
mkSourceHandle h = case h.handleType of
  Source -> Just (SourceHandle h)
  Target -> Nothing

mkTargetHandle :: Handle -> Maybe TargetHandle
mkTargetHandle h = case h.handleType of
  Target -> Just (TargetHandle h)
  Source -> Nothing

unSourceHandle :: SourceHandle -> Handle
unSourceHandle (SourceHandle h) = h

unTargetHandle :: TargetHandle -> Handle
unTargetHandle (TargetHandle h) = h

-- | `validate` is the type of the `isValidConnection` callback. The
-- | downstream React layer specialises it to `IsValidConnection` from
-- | `System.Types.Connection`. Parameterising here breaks the otherwise
-- | mutual-import cycle between the Handle and Connection modules.
type HandleProps validate =
  { handleType :: HandleType
  , position :: Position
  , isConnectable :: Boolean
  , isConnectableStart :: Boolean
  , isConnectableEnd :: Boolean
  , isValidConnection :: Maybe validate
  , id :: Maybe String
  }

defaultHandleProps :: forall v. HandleProps v
defaultHandleProps =
  { handleType: Source
  , position: PosTop
  , isConnectable: true
  , isConnectableStart: true
  , isConnectableEnd: true
  , isValidConnection: Nothing
  , id: Nothing
  }
