"""The 23 card classes, in the fixed order of docs/classes.md (index = class id)."""

CLASS_NAMES = (
    *(f"n{i}" for i in range(13)),
    "plus2",
    "plus4",
    "plus6",
    "plus8",
    "plus10",
    "x2",
    "freeze",
    "flip_three",
    "second_chance",
    "back",
)
NUM_CLASSES = len(CLASS_NAMES)
CLASS_ID = {name: i for i, name in enumerate(CLASS_NAMES)}

NUMBER_CARDS = frozenset(CLASS_NAMES[:13])
PLUS_CARDS = frozenset(("plus2", "plus4", "plus6", "plus8", "plus10"))
ACTION_CARDS = frozenset(("freeze", "flip_three", "second_chance"))
BACK = "back"

# Cards that change a banked hand's score: numbers, plus cards and x2.
SCORING_CARDS = NUMBER_CARDS | PLUS_CARDS | {"x2"}

# Extra spellings accepted in hand-typed labels files, besides the class names
# themselves. Bare numbers 0-12 and "+2".."+10" are handled in card_from_token.
ALIASES = {
    "x2": "x2",
    "×2": "x2",
    "flip3": "flip_three",
    "flip_3": "flip_three",
    "flipthree": "flip_three",
    "second": "second_chance",
    "2nd": "second_chance",
    "secondchance": "second_chance",
    "frz": "freeze",
}


def card_from_token(token: str) -> str:
    """Turn one hand-typed card token into a class name, or raise ValueError.

    Accepts class names (n7, plus4, flip_three), bare numbers (7), plus cards
    written as +4, and the aliases above. Case and "-" versus "_" do not matter.
    """
    t = token.strip().lower().replace("-", "_")
    if t in CLASS_ID:
        return t
    if t.isdigit() and int(t) <= 12 and str(int(t)) == t:
        return f"n{t}"
    if t.startswith("+") and f"plus{t[1:]}" in PLUS_CARDS:
        return f"plus{t[1:]}"
    if t in ALIASES:
        return ALIASES[t]
    raise ValueError(f"unknown card {token!r}")
