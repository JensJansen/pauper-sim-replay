"""Self-check for the replay viewer's event-stream reducer (replay_engine.py)
using fabricated event logs that mirror real GameState.log_event shapes."""
from replay_engine import GameReducer, list_games, reduce_game


def _ev(kind, active_idx=0, turn_player_idx=0, turn=1, phase="main1", **fields):
    return {"kind": kind, "turn": turn, "phase": phase, "active_idx": active_idx,
            "turn_player_idx": turn_player_idx, **fields}


def test_mulligan_rounds_are_individually_visible():
    """Every mulligan-round draw, reject, and bottom-card pick is its own
    step. mulligan_take rejects the whole hand at once (cards=[...]);
    mulligan_bottom is logged once per bottomed card (card=<single name>)."""
    events = [
        _ev("zone_move", phase=None, cards=["A", "B", "C", "D", "E", "F", "G"],
            from_zone="library", to_zone="hand", reason="draw"),
        _ev("zone_move", phase=None, cards=["A", "B", "C", "D", "E", "F", "G"],
            from_zone="hand", to_zone="library", reason="mulligan_take"),
        _ev("zone_move", phase=None, cards=["H", "I", "J", "K", "L", "M", "N"],
            from_zone="library", to_zone="hand", reason="draw"),
        _ev("zone_move", phase=None, card="N", from_zone="hand", to_zone="library_bottom", reason="mulligan_bottom"),
        _ev("turn_start", phase=None),
    ]
    steps = GameReducer(events).run()
    kinds = [s["kind"] for s in steps]
    assert kinds == ["zone_move", "zone_move", "zone_move", "zone_move", "turn_start"]
    assert sorted(steps[2]["players"][0]["hand"]) == ["H", "I", "J", "K", "L", "M", "N"]
    assert sorted(steps[-1]["players"][0]["hand"]) == ["H", "I", "J", "K", "L", "M"]
    assert steps[-1]["players"][0]["library_remaining"] == 60 - 6


def test_cast_and_resolve_to_battlefield():
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", card="Grizzly Bears", from_zone="hand", to_zone="stack", controller=0),
        _ev("zone_move", phase="main1", card="Grizzly Bears", from_zone="stack", reason="resolve"),
        _ev("zone_move", phase="main1", permanent=["Grizzly Bears", 0], from_zone="stack", to_zone="battlefield",
            tapped=False, card_type="CREATURE", power=2, toughness=2),
    ]
    steps = GameReducer(events).run()
    p0 = steps[-1]["players"][0]
    assert p0["hand"] == []
    assert steps[-1]["stack"] == []
    assert p0["battlefield"] == [
        {"name": "Grizzly Bears", "slot": 0, "tapped": False, "power": 2, "toughness": 2,
         "base_power": 2, "base_toughness": 2,
         "is_token": False, "card_type": "CREATURE", "attacking": False, "blocking": None,
         "enchanting": None}
    ]


def test_stats_changed_updates_live_pt_but_not_base():
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", permanent=["Grizzly Bears", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="CREATURE", power=2, toughness=2),
        _ev("stats_changed", phase="main1", permanent=["Grizzly Bears", 0], power=3, toughness=3),
    ]
    steps = GameReducer(events).run()
    bear = steps[-1]["players"][0]["battlefield"][0]
    assert bear["power"] == 3 and bear["toughness"] == 3
    assert bear["base_power"] == 2 and bear["base_toughness"] == 2


def test_mana_tap_and_spend():
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", permanent=["Forest", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="LAND"),
        _ev("mana_tap", phase="main1", permanent=["Forest", 0], produced=["G"]),
        _ev("mana_spend", phase="main1", color="G"),
    ]
    steps = GameReducer(events).run()
    assert steps[-2]["players"][0]["mana_pool"]["G"] == 1
    assert steps[-2]["players"][0]["battlefield"][0]["tapped"] is True
    assert steps[-1]["players"][0]["mana_pool"]["G"] == 0


def test_tap_or_untap_and_untap_step_flip_tapped_state():
    """"tap_or_untap" flips tapped either direction per now_tapped;
    "untap_step" flips every listed permanent to untapped in one batch."""
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", permanent=["Wellwisher", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="CREATURE", power=1, toughness=1),
        _ev("tap_or_untap", phase="upkeep", permanent=["Wellwisher", 0], owner_idx=0, now_tapped=True, reason="activate"),
    ]
    steps = GameReducer(events).run()
    assert steps[-1]["players"][0]["battlefield"][0]["tapped"] is True

    events += [_ev("untap_step", phase="untap", untapped=[["Wellwisher", 0]])]
    steps = GameReducer(events).run()
    assert steps[-1]["players"][0]["battlefield"][0]["tapped"] is False


def test_legacy_tap_and_untap_kinds_still_replay():
    """"tap"/"untap" are superseded by "tap_or_untap" but their handlers
    must stay wired: already-committed logs can still contain them."""
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", permanent=["Forest", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="LAND"),
        _ev("tap", phase="main1", permanent=["Forest", 0], reason="activate"),
    ]
    steps = GameReducer(events).run()
    assert steps[-1]["players"][0]["battlefield"][0]["tapped"] is True

    events += [_ev("untap", phase="main1", permanent=["Forest", 0], reason="quirion_ranger")]
    steps = GameReducer(events).run()
    assert steps[-1]["players"][0]["battlefield"][0]["tapped"] is False


def test_tap_or_untap_owner_idx_disambiguates_same_name_slot_collision():
    """Two players' first copy of the same card can share a (name, slot) key.
    Without an explicit owner, the dual-battlefield scan would silently flip
    the wrong player's permanent in a mirror match."""
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", active_idx=0, phase="main1", permanent=["Forest", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="LAND"),
        _ev("zone_move", active_idx=1, phase="main1", permanent=["Forest", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="LAND"),
        _ev("tap_or_untap", phase="main1", permanent=["Forest", 0], owner_idx=1, now_tapped=True, reason="activate"),
    ]
    steps = GameReducer(events).run()
    assert steps[-1]["players"][0]["battlefield"][0]["tapped"] is False
    assert steps[-1]["players"][1]["battlefield"][0]["tapped"] is True


def test_tap_or_untap_without_owner_idx_falls_back_to_dual_scan():
    """An event predating owner_idx must still replay via the best-effort
    dual-battlefield scan."""
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", active_idx=1, phase="main1", permanent=["Forest", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="LAND"),
        _ev("tap_or_untap", phase="main1", permanent=["Forest", 0], now_tapped=True, reason="activate"),
    ]
    steps = GameReducer(events).run()
    assert steps[-1]["players"][1]["battlefield"][0]["tapped"] is True


def _combat_events(phases):
    """An attacker and a blocker through `phases`, then main2. Each phase needs its own real event (life_change) to
    surface its own phase_change step -- an empty one collapses away."""
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", permanent=["Grizzly Bears", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="CREATURE", power=2, toughness=2),
        _ev("zone_move", phase="main1", active_idx=1, permanent=["Wall of Roots", 0], from_zone="hand",
            to_zone="battlefield", tapped=False, card_type="CREATURE", power=0, toughness=5),
        _ev("phase_change", phase="declare_attackers"),
        _ev("attack_declared", phase="declare_attackers", attacker=["Grizzly Bears", 0], tapped=True),
        _ev("phase_change", phase="declare_blockers"),
        _ev("block_assigned", phase="declare_blockers", active_idx=1, attacker=["Grizzly Bears", 0],
            blocker=["Wall of Roots", 0]),
    ]
    for phase in [*phases, "main2"]:
        events += [_ev("phase_change", phase=phase), _ev("life_change", phase=phase, player_idx=1, new_total=20, amount=0)]
    return GameReducer(events).run()


def _in_combat(step):
    """(the attacker's attacking mark, the blocker's blocking mark) at `step`."""
    return step["players"][0]["battlefield"][0]["attacking"], step["players"][1]["battlefield"][0]["blocking"]


def test_creatures_stay_in_combat_until_the_end_of_combat_step_is_over():
    """511.3: a creature is removed from combat as the end of combat step ends, so the marks last through both
    combat damage steps and the end of combat step, and clear at main2."""
    steps = _combat_events(["first_strike_damage", "combat_damage", "end_of_combat"])
    at = {s["phase"]: s for s in steps if s["kind"] == "life_change"}
    for phase in ("first_strike_damage", "combat_damage", "end_of_combat"):
        assert _in_combat(at[phase]) == (True, ["Grizzly Bears", 0]), phase
    assert _in_combat(at["main2"]) == (False, None)


def test_a_log_without_an_end_of_combat_step_clears_combat_at_main2():
    """A log from before the engine had an end of combat step (2026-12-28) goes from combat damage to main2."""
    steps = _combat_events(["combat_damage"])
    at = {s["phase"]: s for s in steps if s["kind"] == "life_change"}
    assert _in_combat(at["combat_damage"]) == (True, ["Grizzly Bears", 0])
    assert _in_combat(at["main2"]) == (False, None)


def test_countered_spell_goes_to_controllers_graveyard():
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", card="Lightning Bolt", from_zone="hand", to_zone="stack", controller=0),
        _ev("countered", phase="main1", card="Lightning Bolt", controller=0),
    ]
    steps = GameReducer(events).run()
    assert steps[-1]["stack"] == []
    assert [c for c in steps[-1]["players"][0]["graveyard"]] == ["Lightning Bolt"]


def test_state_based_death_moves_to_graveyard():
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", permanent=["Grizzly Bears", 0], from_zone="hand", to_zone="battlefield",
            tapped=False, card_type="CREATURE", power=2, toughness=2),
        _ev("state_based_death", phase="combat_damage", owner_idx=0, permanent=["Grizzly Bears", 0]),
    ]
    steps = GameReducer(events).run()
    p0 = steps[-1]["players"][0]
    assert p0["battlefield"] == []
    assert p0["graveyard"] == ["Grizzly Bears"]


def test_same_phase_flashback_does_not_duplicate_card():
    """A card recast in the same phase it just resolved must reuse that
    resolution, not spawn a phantom second copy stuck on the stack."""
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="main1", card="Lava Dart", from_zone="hand", to_zone="stack", controller=0),
        _ev("zone_move", phase="main1", card="Lava Dart", from_zone="stack", reason="resolve"),
        _ev("zone_move", phase="main1", card="Lava Dart", from_zone=None, to_zone="stack", controller=0),
        _ev("zone_move", phase="main1", card="Lava Dart", from_zone="stack", to_zone="exile", reason="flashback"),
    ]
    steps = GameReducer(events).run()
    p0 = steps[-1]["players"][0]
    assert [c["name"] for c in steps[-1]["stack"]] == ["Lava Dart"]  # resolving item still shown on its resolve step
    assert p0["exile"] == ["Lava Dart"]
    assert p0["graveyard"] == []


def test_library_remaining_nets_correctly_across_a_mulligan():
    """Owner-authorized simplification: mill/put-back (Brainstorm-style, not a
    mulligan) still don't move this counter."""
    events = [
        _ev("zone_move", phase=None, cards=["A", "B", "C", "D", "E", "F", "G"],
            from_zone="library", to_zone="hand", reason="draw"),
        _ev("zone_move", phase=None, cards=["A", "B", "C", "D", "E", "F", "G"],
            from_zone="hand", to_zone="library", reason="mulligan_take"),
        _ev("zone_move", phase=None, cards=["H", "I", "J", "K", "L", "M", "N"],
            from_zone="library", to_zone="hand", reason="draw"),
        _ev("zone_move", phase=None, card="N", from_zone="hand", to_zone="library_bottom", reason="mulligan_bottom"),
        _ev("turn_start", phase=None),
        _ev("zone_move", phase="draw", card="O", from_zone="library", to_zone="hand", reason="draw"),
        _ev("mill", phase="main1", player_idx=0, count=2, cards=["P", "Q"]),
        _ev("put_on_top", phase="main1", cards=["O"]),
    ]
    steps = GameReducer(events).run()
    assert steps[-1]["players"][0]["library_remaining"] == 53


def test_aura_attached_resolves_cross_player_target():
    """A Pacifism-style aura controlled by P1, enchanting P0's creature,
    resolves "enchanting" to the target's controller, not the aura's."""
    events = [
        _ev("turn_start", phase=None),
        _ev("zone_move", active_idx=0, phase="main1", permanent=["Grizzly Bears", 0], from_zone="hand",
            to_zone="battlefield", tapped=False, card_type="CREATURE", power=2, toughness=2),
        _ev("zone_move", active_idx=1, phase="main1", permanent=["Pacifism", 0], from_zone="hand",
            to_zone="battlefield", tapped=False, card_type="ENCHANTMENT"),
        _ev("aura_attached", active_idx=1, phase="main1", aura=["Pacifism", 0], target=["Grizzly Bears", 0]),
    ]
    steps = GameReducer(events).run()
    pacifism = steps[-1]["players"][1]["battlefield"][0]
    assert pacifism["enchanting"] == {"controller_idx": 0, "name": "Grizzly Bears", "slot": 0}


def test_decision_weights_step_formats_candidates_and_flushes_with_a_following_action():
    """decision_weights is buffered like phase_change: it only surfaces once
    a real action follows in the same phase, which also flushes the phase
    header."""
    events = [
        _ev("turn_start", phase=None),
        _ev("phase_change", phase="main1"),  # buffered until something real flushes it
        _ev("decision_weights", phase="main1", network="main", chosen_index=1, value_estimate=0.42,
            pointer_kind="declare_attackers",
            candidates=[
                {"index": 0, "probability": 0.1, "fixed_label": "Pass", "pointer_identity": None},
                {"index": 1, "probability": 0.7, "fixed_label": None,
                 "pointer_identity": {"name": "Grizzly Bears", "slot": 0, "controller": 0}},
                {"index": 2, "probability": 0.2, "fixed_label": None,
                 "pointer_identity": {"name": "Lightning Bolt", "slot": None, "controller": 1}},
            ]),
        _ev("zone_move", phase="main1", card="Grizzly Bears", from_zone="hand", to_zone="stack", controller=0),
    ]
    steps = GameReducer(events).run()
    kinds = [s["kind"] for s in steps]
    assert kinds == ["turn_start", "phase_change", "decision_weights", "zone_move"]
    dw = steps[2]
    assert dw["network"] == "main" and dw["chosen_index"] == 1 and dw["value_estimate"] == 0.42
    assert dw["pointer_kind"] == "declare_attackers"
    labels = [c["label"] for c in dw["candidates"]]
    assert labels == ["Pass", "Grizzly Bears (slot 0) (P0)", "Lightning Bolt (P1)"]
    assert dw["players"] == steps[0]["players"], "decision_weights is non-board-mutating"


def test_decision_only_phase_collapses_like_an_empty_one():
    """A decision_weights step with no following real action disappears
    along with its phase header, same as a phase with no decisions at all."""
    events = [
        _ev("turn_start", phase=None),
        _ev("phase_change", phase="main1"),
        _ev("decision_weights", phase="main1", network="main", chosen_index=0, value_estimate=0.1,
            pointer_kind=None,
            candidates=[{"index": 0, "probability": 0.9, "fixed_label": "Pass", "pointer_identity": None}]),
        _ev("phase_change", phase="combat_start"),
        _ev("zone_move", phase="combat_start", card="Island", from_zone="library", to_zone="hand", reason="draw"),
    ]
    steps = GameReducer(events).run()
    kinds_and_phases = [(s["kind"], s.get("phase")) for s in steps]
    assert kinds_and_phases == [
        ("turn_start", None),
        ("phase_change", "combat_start"),
        ("zone_move", "combat_start"),
    ]


def test_pass_produces_no_step_regardless_of_stack():
    """"pass" itself must never appear in the scrubber timeline."""
    events = [
        _ev("turn_start", phase=None),
        _ev("pass", phase="main1"),
        _ev("phase_change", phase="combat_start"),
        _ev("zone_move", phase="main1", card="Lightning Bolt", from_zone="hand", to_zone="stack", controller=0),
        _ev("pass", phase="main1"),
        _ev("pass", phase="main1", active_idx=1),
        _ev("zone_move", phase="main1", card="Lightning Bolt", from_zone="stack", reason="resolve"),
    ]
    steps = GameReducer(events).run()
    kinds = [s["kind"] for s in steps]
    assert "pass" not in kinds
    assert kinds == ["turn_start", "phase_change", "zone_move", "zone_move"]
    # the resolve step still shows the resolving spell on the stack; the next step doesn't
    assert [c["name"] for c in steps[-1]["stack"]] == ["Lightning Bolt"]


def test_empty_phases_collapse():
    """A phase with nothing but priority passes in it is skipped entirely;
    a phase with a real event still shows its own phase_change step."""
    events = [
        _ev("turn_start", phase=None),
        _ev("phase_change", phase="upkeep"),
        _ev("phase_change", phase="draw"),
        _ev("zone_move", phase="draw", card="Island", from_zone="library", to_zone="hand", reason="draw"),
        _ev("phase_change", phase="main1"),
        _ev("phase_change", phase="combat_start"),
        _ev("phase_change", phase="declare_attackers"),
    ]
    steps = GameReducer(events).run()
    kinds_and_phases = [(s["kind"], s.get("phase")) for s in steps]
    assert kinds_and_phases == [
        ("turn_start", None),
        ("phase_change", "draw"),
        ("zone_move", "draw"),
    ]


def test_list_games_labels_from_matchup_meta():
    doc = {"meta": {"matchup": ["red_aggro", "blue_control"]},
           "games": [{"game_index": 0, "events": [_ev("turn_start", phase=None)]}]}
    result = list_games(doc)
    assert "red_aggro vs blue_control" in result["games"][0]["label"]
    assert result["games"][0]["num_events"] == 1


def test_list_games_labels_round_robin_games_by_their_own_pairing():
    doc = {"meta": {"mode": "eval", "matchup": None, "decks": ["dmir_terror", "elves"]},
           "games": [
               {"game_index": 0, "deck_a": "dmir_terror", "deck_b": "dmir_terror",
                "events": [_ev("turn_start", phase=None)]},
               {"game_index": 1, "deck_a": "dmir_terror", "deck_b": "dmir_terror",
                "events": [_ev("turn_start", phase=None)]},
               {"game_index": 2, "deck_a": "dmir_terror", "deck_b": "elves",
                "events": [_ev("turn_start", phase=None)]},
           ]}
    labels = [g["label"] for g in list_games(doc)["games"]]
    assert "dmir_terror vs dmir_terror" in labels[0] and "game 1" in labels[0]
    assert "dmir_terror vs dmir_terror" in labels[1] and "game 2" in labels[1]
    assert labels[0] != labels[1]
    assert "dmir_terror vs elves" in labels[2] and "game 1" in labels[2]


def test_reduce_game_rejects_non_event_stream_log():
    doc = {"meta": {}, "games": [{"game_index": 0, "events": [{"kind": "not_a_real_kind"}]}]}
    try:
        reduce_game(doc, 0)
        assert False, "expected a ValueError for a non-event-stream log"
    except ValueError:
        pass
