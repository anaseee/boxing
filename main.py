import cv2
import mediapipe as mp
import math
import time
import random

# ==========================================
# POWERGAME - STEP 6E + 6F
# Better Battle Mechanics + Win/Lose
# ==========================================


# ==========================================
# MEDIAPIPE
# ==========================================

mp_hands = mp.solutions.hands
mp_drawing = mp.solutions.drawing_utils

hands = mp_hands.Hands(
    static_image_mode=False,
    max_num_hands=2,
    min_detection_confidence=0.5,
    min_tracking_confidence=0.5
)


# ==========================================
# GAME SETTINGS
# ==========================================

PLAYER_MAX_HP = 100
ENEMY_MAX_HP = 100

PLAYER_ATTACK_COOLDOWN = 1.2

game_state = "selection"

selected_character = None
enemy_character = None

player_hp = PLAYER_MAX_HP
enemy_hp = ENEMY_MAX_HP

game_over = False
winner = ""

# Prevent holding gesture from repeatedly attacking
gesture_ready = True
previous_gesture = "NONE"

# Enemy AI
last_enemy_attack = 0
enemy_attack_interval = 3.0

# Messages
battle_message = ""
message_start_time = 0

damage_message = ""
damage_message_start_time = 0


# ==========================================
# CHARACTER DATA
# ==========================================

characters = {

    "1": {
        "name": "SPIDER-MAN",
        "power": "WEB ATTACK!",
        "gesture": "WEB",
        "damage": 10,
        "enemy_speed": (1.5, 2.5)
    },

    "2": {
        "name": "IRON MAN",
        "power": "REPULSOR BLAST!",
        "gesture": "TWO",
        "damage": 15,
        "enemy_speed": (2.0, 3.0)
    },

    "3": {
        "name": "HULK",
        "power": "HULK SMASH!",
        "gesture": "FIST",
        "damage": 25,
        "enemy_speed": (3.0, 4.5)
    },

    "4": {
        "name": "THOR",
        "power": "MJOLNIR STRIKE!",
        "gesture": "ONE",
        "damage": 20,
        "enemy_speed": (2.5, 3.5)
    },

    "5": {
        "name": "THANOS",
        "power": "INFINITY SNAP!",
        "gesture": "SNAP",
        "damage": 40,
        "enemy_speed": (3.5, 5.0)
    }
}


# ==========================================
# RESET BATTLE
# ==========================================

def reset_battle():

    global player_hp
    global enemy_hp
    global game_over
    global winner

    global gesture_ready
    global previous_gesture

    global last_enemy_attack
    global enemy_attack_interval

    global battle_message
    global damage_message

    player_hp = PLAYER_MAX_HP
    enemy_hp = ENEMY_MAX_HP

    game_over = False
    winner = ""

    gesture_ready = True
    previous_gesture = "NONE"

    last_enemy_attack = time.time()

    if enemy_character:

        enemy_attack_interval = random.uniform(
            enemy_character["enemy_speed"][0],
            enemy_character["enemy_speed"][1]
        )

    battle_message = ""
    damage_message = ""


# ==========================================
# SELECT RANDOM ENEMY
# ==========================================

def select_enemy(player):

    available = []

    for key in characters:

        if characters[key]["name"] != player["name"]:

            available.append(characters[key])

    return random.choice(available)


# ==========================================
# FINGER DETECTION
# ==========================================

def get_fingers(hand_landmarks):

    index_tip = hand_landmarks.landmark[8]
    middle_tip = hand_landmarks.landmark[12]
    ring_tip = hand_landmarks.landmark[16]
    pinky_tip = hand_landmarks.landmark[20]

    index_pip = hand_landmarks.landmark[6]
    middle_pip = hand_landmarks.landmark[10]
    ring_pip = hand_landmarks.landmark[14]
    pinky_pip = hand_landmarks.landmark[18]

    fingers = []

    if index_tip.y < index_pip.y:
        fingers.append(1)
    else:
        fingers.append(0)

    if middle_tip.y < middle_pip.y:
        fingers.append(1)
    else:
        fingers.append(0)

    if ring_tip.y < ring_pip.y:
        fingers.append(1)
    else:
        fingers.append(0)

    if pinky_tip.y < pinky_pip.y:
        fingers.append(1)
    else:
        fingers.append(0)

    return fingers


# ==========================================
# GESTURE RECOGNITION
# ==========================================

def recognize_gesture(fingers, hand_landmarks):

    thumb_tip = hand_landmarks.landmark[4]
    middle_tip = hand_landmarks.landmark[12]

    distance = math.sqrt(
        (thumb_tip.x - middle_tip.x) ** 2 +
        (thumb_tip.y - middle_tip.y) ** 2
    )

    # Thanos - Snap
    if distance < 0.06:

        return "SNAP"

    # Hulk - Fist
    elif fingers == [0, 0, 0, 0]:

        return "FIST"

    # Thor - One finger
    elif fingers == [1, 0, 0, 0]:

        return "ONE"

    # Iron Man - Two fingers
    elif fingers == [1, 1, 0, 0]:

        return "TWO"

    # Spider-Man - Web
    elif fingers == [1, 0, 0, 1]:

        return "WEB"

    else:

        return "UNKNOWN"


# ==========================================
# HEALTH BAR
# ==========================================

def draw_health_bar(
    frame,
    x,
    y,
    width,
    height,
    health,
    max_health,
    label
):

    health = max(0, health)

    # Border
    cv2.rectangle(
        frame,
        (x, y),
        (x + width, y + height),
        (255, 255, 255),
        2
    )

    health_width = int(
        width * health / max_health
    )

    if health > 60:

        color = (0, 255, 0)

    elif health > 30:

        color = (0, 255, 255)

    else:

        color = (0, 0, 255)

    cv2.rectangle(
        frame,
        (x, y),
        (x + health_width, y + height),
        color,
        -1
    )

    cv2.putText(
        frame,
        label,
        (x, y - 10),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.7,
        (255, 255, 255),
        2
    )

    cv2.putText(
        frame,
        str(health) + " / " + str(max_health),
        (x + 10, y + 23),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.6,
        (255, 255, 255),
        2
    )


# ==========================================
# CHARACTER SELECTION SCREEN
# ==========================================

def draw_selection_screen(frame):

    frame[:] = (20, 20, 30)

    cv2.putText(
        frame,
        "POWERGAME",
        (frame.shape[1] // 2 - 170, 70),
        cv2.FONT_HERSHEY_SIMPLEX,
        1.6,
        (255, 255, 255),
        4
    )

    cv2.putText(
        frame,
        "SELECT YOUR HERO",
        (frame.shape[1] // 2 - 150, 115),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.8,
        (200, 200, 200),
        2
    )

    options = [
        ("1", "SPIDER-MAN", "WEB ATTACK", "10"),
        ("2", "IRON MAN", "REPULSOR BLAST", "15"),
        ("3", "HULK", "HULK SMASH", "25"),
        ("4", "THOR", "MJOLNIR STRIKE", "20"),
        ("5", "THANOS", "INFINITY SNAP", "40")
    ]

    start_y = 180

    for i, option in enumerate(options):

        number = option[0]
        name = option[1]
        power = option[2]
        damage = option[3]

        y = start_y + i * 70

        cv2.rectangle(
            frame,
            (150, y - 30),
            (210, y + 20),
            (70, 70, 70),
            -1
        )

        cv2.putText(
            frame,
            number,
            (168, y + 8),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.8,
            (255, 255, 255),
            2
        )

        cv2.putText(
            frame,
            name,
            (240, y),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.8,
            (255, 255, 255),
            2
        )

        cv2.putText(
            frame,
            power,
            (480, y),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.6,
            (200, 200, 200),
            2
        )

        cv2.putText(
            frame,
            damage + " DAMAGE",
            (700, y),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.6,
            (0, 200, 255),
            2
        )

    cv2.putText(
        frame,
        "PRESS 1 - 5 TO SELECT",
        (frame.shape[1] // 2 - 170, frame.shape[0] - 50),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.7,
        (255, 255, 255),
        2
    )


# ==========================================
# CAMERA
# ==========================================

camera = cv2.VideoCapture(0)

if not camera.isOpened():

    print("Could not access camera")

    exit()


# ==========================================
# MAIN LOOP
# ==========================================

while True:

    success, frame = camera.read()

    if not success:

        print("Could not read camera")

        break

    frame = cv2.flip(frame, 1)


    # ======================================
    # CHARACTER SELECTION
    # ======================================

    if game_state == "selection":

        draw_selection_screen(frame)

        cv2.imshow(
            "POWERGAME",
            frame
        )

        key = cv2.waitKey(1) & 0xFF

        # Quit
        if key == ord("q") or key == ord("Q"):

            break

        # Select character
        if chr(key) in characters:

            selected_character = characters[chr(key)]

            enemy_character = select_enemy(
                selected_character
            )

            reset_battle()

            game_state = "battle"

            print()
            print("================================")
            print("        BATTLE START")
            print("================================")

            print(
                "PLAYER:",
                selected_character["name"]
            )

            print(
                "POWER:",
                selected_character["power"]
            )

            print(
                "ENEMY:",
                enemy_character["name"]
            )

            print(
                "ENEMY POWER:",
                enemy_character["power"]
            )

            print("================================")
            print()

        continue


    # ======================================
    # BATTLE
    # ======================================

    rgb_frame = cv2.cvtColor(
        frame,
        cv2.COLOR_BGR2RGB
    )

    results = hands.process(rgb_frame)

    detected_gesture = "NONE"


    # ======================================
    # HAND DETECTION
    # ======================================

    if results.multi_hand_landmarks:

        hand_landmarks = results.multi_hand_landmarks[0]

        mp_drawing.draw_landmarks(
            frame,
            hand_landmarks,
            mp_hands.HAND_CONNECTIONS
        )

        fingers = get_fingers(
            hand_landmarks
        )

        detected_gesture = recognize_gesture(
            fingers,
            hand_landmarks
        )


    # ======================================
    # GESTURE ATTACK SYSTEM
    # ======================================

    current_time = time.time()

    required_gesture = selected_character["gesture"]

    # Detect release
    if detected_gesture != required_gesture:

        gesture_ready = True


    # Attack only when gesture is newly made
    if (
        detected_gesture == required_gesture
        and gesture_ready
        and not game_over
    ):

        enemy_hp -= selected_character["damage"]

        gesture_ready = False

        last_player_power = selected_character["power"]

        battle_message = (
            selected_character["name"]
            + " → "
            + selected_character["power"]
        )

        message_start_time = current_time

        damage_message = "-" + str(
            selected_character["damage"]
        ) + " HP"

        damage_message_start_time = current_time

        print(
            "PLAYER:",
            selected_character["power"],
            "Damage:",
            selected_character["damage"]
        )

        print(
            "Enemy HP:",
            enemy_hp
        )

        # Enemy defeated
        if enemy_hp <= 0:

            enemy_hp = 0

            game_over = True

            winner = "PLAYER WINS!"

            print("🏆 PLAYER WINS!")


    # ======================================
    # ENEMY AI
    # ======================================

    if not game_over:

        if current_time - last_enemy_attack >= enemy_attack_interval:

            enemy_damage = enemy_character["damage"]

            enemy_power = enemy_character["power"]

            player_hp -= enemy_damage

            last_enemy_attack = current_time

            enemy_attack_interval = random.uniform(
                enemy_character["enemy_speed"][0],
                enemy_character["enemy_speed"][1]
            )

            battle_message = (
                enemy_character["name"]
                + " → "
                + enemy_power
            )

            message_start_time = current_time

            damage_message = "-" + str(
                enemy_damage
            ) + " HP"

            damage_message_start_time = current_time

            print(
                "ENEMY:",
                enemy_power,
                "Damage:",
                enemy_damage
            )

            print(
                "Player HP:",
                player_hp
            )

            # Player defeated
            if player_hp <= 0:

                player_hp = 0

                game_over = True

                winner = "ENEMY WINS!"

                print("💀 ENEMY WINS!")


    # ======================================
    # TITLE
    # ======================================

    cv2.putText(
        frame,
        "POWERGAME",
        (30, 40),
        cv2.FONT_HERSHEY_SIMPLEX,
        1.2,
        (255, 255, 255),
        3
    )


    # ======================================
    # PLAYER
    # ======================================

    cv2.putText(
        frame,
        selected_character["name"],
        (30, 70),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.7,
        (0, 255, 255),
        2
    )


    # ======================================
    # ENEMY
    # ======================================

    cv2.putText(
        frame,
        enemy_character["name"],
        (frame.shape[1] - 220, 70),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.7,
        (0, 100, 255),
        2
    )


    # ======================================
    # HEALTH
    # ======================================

    draw_health_bar(
        frame,
        30,
        100,
        300,
        30,
        player_hp,
        PLAYER_MAX_HP,
        "PLAYER"
    )

    draw_health_bar(
        frame,
        frame.shape[1] - 330,
        100,
        300,
        30,
        enemy_hp,
        ENEMY_MAX_HP,
        "ENEMY"
    )


    # ======================================
    # POWERS
    # ======================================

    cv2.putText(
        frame,
        "YOUR POWER:",
        (30, 180),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.7,
        (255, 255, 255),
        2
    )

    cv2.putText(
        frame,
        selected_character["power"],
        (30, 215),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.8,
        (0, 255, 255),
        2
    )


    cv2.putText(
        frame,
        "ENEMY POWER:",
        (frame.shape[1] - 330, 180),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.7,
        (255, 255, 255),
        2
    )

    cv2.putText(
        frame,
        enemy_character["power"],
        (frame.shape[1] - 330, 215),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.65,
        (0, 100, 255),
        2
    )


    # ======================================
    # GESTURE
    # ======================================

    cv2.putText(
        frame,
        "GESTURE: " + detected_gesture,
        (30, 260),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.7,
        (255, 255, 255),
        2
    )


    # ======================================
    # BATTLE MESSAGE
    # ======================================

    if (
        battle_message != ""
        and time.time() - message_start_time < 1.5
    ):

        cv2.putText(
            frame,
            battle_message,
            (30, 310),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.65,
            (0, 255, 255),
            2
        )


    # ======================================
    # DAMAGE MESSAGE
    # ======================================

    if (
        damage_message != ""
        and time.time() - damage_message_start_time < 1.0
    ):

        cv2.putText(
            frame,
            damage_message,
            (
                frame.shape[1] // 2 - 50,
                300
            ),
            cv2.FONT_HERSHEY_SIMPLEX,
            1.0,
            (0, 0, 255),
            3
        )


    # ======================================
    # GAME OVER
    # ======================================

    if game_over:

        cv2.rectangle(
            frame,
            (100, 280),
            (frame.shape[1] - 100, 460),
            (0, 0, 0),
            -1
        )

        if winner == "PLAYER WINS!":

            winner_color = (0, 255, 0)

        else:

            winner_color = (0, 0, 255)

        cv2.putText(
            frame,
            winner,
            (
                frame.shape[1] // 2 - 180,
                350
            ),
            cv2.FONT_HERSHEY_SIMPLEX,
            1.4,
            winner_color,
            4
        )

        cv2.putText(
            frame,
            "R = CHARACTER SELECT",
            (
                frame.shape[1] // 2 - 170,
                405
            ),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.7,
            (255, 255, 255),
            2
        )

        cv2.putText(
            frame,
            "Q = QUIT",
            (
                frame.shape[1] // 2 - 70,
                440
            ),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.6,
            (255, 255, 255),
            2
        )


    # ======================================
    # CONTROLS
    # ======================================

    cv2.putText(
        frame,
        "R = Character Select",
        (30, frame.shape[0] - 40),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.6,
        (255, 255, 255),
        2
    )

    cv2.putText(
        frame,
        "Q = Quit",
        (30, frame.shape[0] - 15),
        cv2.FONT_HERSHEY_SIMPLEX,
        0.6,
        (255, 255, 255),
        2
    )


    # ======================================
    # DISPLAY
    # ======================================

    cv2.imshow(
        "POWERGAME",
        frame
    )


    # ======================================
    # KEYBOARD
    # ======================================

    key = cv2.waitKey(1) & 0xFF

    # Quit
    if key == ord("q") or key == ord("Q"):

        break


    # Character selection
    if key == ord("r") or key == ord("R"):

        selected_character = None
        enemy_character = None

        reset_battle()

        game_state = "selection"

        print("Returned to character selection")


# ==========================================
# CLEANUP
# ==========================================

camera.release()

cv2.destroyAllWindows()

hands.close()