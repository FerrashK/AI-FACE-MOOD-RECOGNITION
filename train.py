
"""
Facial Expression Recognition - CNN Model Training

Python: 3.11.9
TensorFlow: 2.17.1
Dataset: FER-2013

Run:
python train.py --epochs 40 --batch 64 --lr 0.001 --val 0.15
"""

import argparse
import json
import os
from pathlib import Path

import cv2
import numpy as np
import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt
import tensorflow as tf

from tensorflow.keras import layers, models, callbacks
from sklearn.metrics import classification_report, confusion_matrix


# --------------------------------------------------
# 1. CONFIGURATION
# --------------------------------------------------

CLASSES = [
    "angry",
    "disgust",
    "fear",
    "happy",
    "sad",
    "surprise",
    "neutral"
]

IMG_SIZE = (48, 48)
CHANNELS = 1
NUM_CLASSES = len(CLASSES)

tf.keras.utils.set_random_seed(42)

parser = argparse.ArgumentParser(
    description="Train Facial Expression Recognition CNN"
)

parser.add_argument("--data", default="dataset")
parser.add_argument("--epochs", type=int, default=40)
parser.add_argument("--batch", type=int, default=64)
parser.add_argument("--lr", type=float, default=0.001)
parser.add_argument("--val", type=float, default=0.15)

args = parser.parse_args()


# --------------------------------------------------
# 2. VALIDATE DATASET
# --------------------------------------------------

print("\nChecking FER-2013 dataset...")

data_path = Path(args.data)

if not data_path.exists():
    raise SystemExit(f"Dataset folder not found: {data_path}")

counts = {}

for split in ("train", "test"):

    for emotion in CLASSES:

        folder = data_path / split / emotion

        if not folder.is_dir():
            raise SystemExit(
                f"Missing dataset folder: {folder}"
            )

        files = [
            f for f in folder.iterdir()
            if f.is_file()
        ]

        if not files:
            raise SystemExit(
                f"No images found in: {folder}"
            )

        valid_extensions = {
            ".jpg", ".jpeg", ".png", ".bmp"
        }

        image_files = [
            f for f in files
            if f.suffix.lower() in valid_extensions
        ]

        if not image_files:
            raise SystemExit(
                f"No supported images in: {folder}"
            )

        if split == "train":
            counts[emotion] = len(image_files)

        for image_file in image_files:

            image = cv2.imread(
                str(image_file),
                cv2.IMREAD_GRAYSCALE
            )

            if image is None:
                raise SystemExit(
                    f"Unreadable image: {image_file}"
                )

print("Dataset validation successful.")

total_images = sum(counts.values())

print("\nTraining image distribution:")

for emotion in CLASSES:
    print(f"{emotion}: {counts[emotion]}")

print("Total training images:", total_images)


# --------------------------------------------------
# 3. LOAD DATASET
# --------------------------------------------------

print("\nLoading training and validation datasets...")

dataset_options = {
    "labels": "inferred",
    "label_mode": "int",
    "class_names": CLASSES,
    "color_mode": "grayscale",
    "image_size": IMG_SIZE,
    "batch_size": args.batch,
}

train_ds, val_ds = tf.keras.utils.image_dataset_from_directory(
    str(data_path / "train"),
    validation_split=args.val,
    subset="both",
    seed=42,
    shuffle=True,
    **dataset_options
)

test_ds = tf.keras.utils.image_dataset_from_directory(
    str(data_path / "test"),
    shuffle=False,
    **dataset_options
)

# Confirm correct class ordering
assert train_ds.class_names == CLASSES
assert test_ds.class_names == CLASSES

AUTOTUNE = tf.data.AUTOTUNE

# Ensure labels are numerical
def prepare_dataset(images, labels):
    labels = tf.cast(labels, tf.int32)
    images = tf.cast(images, tf.float32)
    return images, labels

train_ds = train_ds.map(
    prepare_dataset,
    num_parallel_calls=AUTOTUNE
)

val_ds = val_ds.map(
    prepare_dataset,
    num_parallel_calls=AUTOTUNE
)

test_ds = test_ds.map(
    prepare_dataset,
    num_parallel_calls=AUTOTUNE
)


# --------------------------------------------------
# 4. CLASS WEIGHT CALCULATION
# --------------------------------------------------

print("\nCalculating class weights...")

weights = {}

for index, emotion in enumerate(CLASSES):

    weights[index] = float(
        (total_images / (NUM_CLASSES * counts[emotion])) ** 0.5
    )

print("Class weights:", weights)

# Convert class weights into per-image sample weights.
# This avoids Keras class_weight compatibility issues.

class_weight_tensor = tf.constant(
    [weights[i] for i in range(NUM_CLASSES)],
    dtype=tf.float32
)

def add_sample_weights(images, labels):

    labels = tf.cast(labels, tf.int32)

    sample_weights = tf.gather(
        class_weight_tensor,
        labels
    )

    return images, labels, sample_weights

train_ds = train_ds.map(
    add_sample_weights,
    num_parallel_calls=AUTOTUNE
)

train_ds = train_ds.prefetch(AUTOTUNE)
val_ds = val_ds.prefetch(AUTOTUNE)
test_ds = test_ds.prefetch(AUTOTUNE)


# --------------------------------------------------
# 5. CNN MODEL ARCHITECTURE
# --------------------------------------------------

print("\nBuilding CNN model...")

net = [
    layers.Input(shape=(48, 48, 1)),
    layers.Rescaling(1.0 / 255),

    layers.RandomFlip("horizontal"),
    layers.RandomRotation(0.08),
    layers.RandomZoom(0.1),
]

for filters in (64, 128, 256):

    for _ in range(2):

        net.extend([
            layers.Conv2D(
                filters,
                kernel_size=3,
                padding="same",
                use_bias=False
            ),

            layers.BatchNormalization(),

            layers.ReLU()
        ])

    net.extend([
        layers.MaxPooling2D(),
        layers.Dropout(0.25)
    ])

net.extend([
    layers.GlobalAveragePooling2D(),

    layers.Dense(
        256,
        activation="relu"
    ),

    layers.Dropout(0.5),

    layers.Dense(
        NUM_CLASSES,
        activation="softmax"
    )
])

model = models.Sequential(net)

model.compile(
    optimizer=tf.keras.optimizers.Adam(
        learning_rate=args.lr
    ),

    loss="sparse_categorical_crossentropy",

    metrics=["accuracy"]
)

model.summary()


# --------------------------------------------------
# 6. CREATE MODEL DIRECTORY
# --------------------------------------------------

os.makedirs("model", exist_ok=True)


# --------------------------------------------------
# 7. TRAINING CALLBACKS
# --------------------------------------------------

checkpoint = callbacks.ModelCheckpoint(
    filepath="model/fer.keras",
    monitor="val_accuracy",
    save_best_only=True,
    mode="max",
    verbose=1
)

reduce_lr = callbacks.ReduceLROnPlateau(
    monitor="val_loss",
    factor=0.5,
    patience=4,
    min_lr=0.000001,
    verbose=1
)

early_stop = callbacks.EarlyStopping(
    monitor="val_loss",
    patience=10,
    restore_best_weights=True,
    verbose=1
)

csv_logger = callbacks.CSVLogger(
    "model/training_log.csv"
)


# --------------------------------------------------
# 8. MODEL TRAINING
# --------------------------------------------------

print("\nStarting CNN training...")

history = model.fit(
    train_ds,
    validation_data=val_ds,
    epochs=args.epochs,
    callbacks=[
        checkpoint,
        reduce_lr,
        early_stop,
        csv_logger
    ],
    verbose=1
)

print("\nTraining completed.")


# --------------------------------------------------
# 9. LOAD BEST SAVED MODEL
# --------------------------------------------------

model_path = "model/fer.keras"

if not os.path.exists(model_path):
    raise SystemExit(
        "Training failed: model checkpoint was not created."
    )

best_model = models.load_model(model_path)

print("\nBest model loaded successfully.")


# --------------------------------------------------
# 10. MODEL EVALUATION
# --------------------------------------------------

print("\nEvaluating test dataset...")

test_loss, test_accuracy = best_model.evaluate(
    test_ds,
    verbose=1
)

print(f"\nTest Loss: {test_loss:.4f}")
print(f"Test Accuracy: {test_accuracy * 100:.2f}%")


# --------------------------------------------------
# 11. GENERATE PREDICTIONS
# --------------------------------------------------

true_labels = []
predicted_labels = []

for images, labels in test_ds:

    predictions = best_model.predict(
        images,
        verbose=0
    )

    predicted_labels.extend(
        np.argmax(predictions, axis=1).tolist()
    )

    true_labels.extend(
        labels.numpy().tolist()
    )

y_true = np.asarray(true_labels, dtype=np.int32)
y_pred = np.asarray(predicted_labels, dtype=np.int32)


# --------------------------------------------------
# 12. CLASSIFICATION REPORT
# --------------------------------------------------

print("\nClassification Report:")

report_text = classification_report(
    y_true,
    y_pred,
    labels=list(range(NUM_CLASSES)),
    target_names=CLASSES,
    zero_division=0
)

print(report_text)

report = classification_report(
    y_true,
    y_pred,
    labels=list(range(NUM_CLASSES)),
    target_names=CLASSES,
    output_dict=True,
    zero_division=0
)

matrix = confusion_matrix(
    y_true,
    y_pred,
    labels=list(range(NUM_CLASSES))
)


# --------------------------------------------------
# 13. SAVE EVALUATION METRICS
# --------------------------------------------------

metrics = {
    "accuracy": float(test_accuracy),
    "loss": float(test_loss),
    "classes": CLASSES,
    "report": report,
    "matrix": matrix.tolist()
}

with open(
    "model/metrics.json",
    "w",
    encoding="utf-8"
) as file:

    json.dump(
        metrics,
        file,
        indent=4
    )

print("\nEvaluation metrics saved.")


# --------------------------------------------------
# 14. SAVE TRAINING GRAPHS
# --------------------------------------------------

print("\nGenerating training graphs...")

fig, axes = plt.subplots(
    1,
    2,
    figsize=(12, 5)
)

# Accuracy graph
axes[0].plot(
    history.history["accuracy"],
    label="Training Accuracy"
)

axes[0].plot(
    history.history["val_accuracy"],
    label="Validation Accuracy"
)

axes[0].set_title("Model Accuracy")
axes[0].set_xlabel("Epoch")
axes[0].set_ylabel("Accuracy")
axes[0].legend()
axes[0].grid(True)

# Loss graph
axes[1].plot(
    history.history["loss"],
    label="Training Loss"
)

axes[1].plot(
    history.history["val_loss"],
    label="Validation Loss"
)

axes[1].set_title("Model Loss")
axes[1].set_xlabel("Epoch")
axes[1].set_ylabel("Loss")
axes[1].legend()
axes[1].grid(True)

fig.tight_layout()

fig.savefig(
    "model/history.png",
    dpi=150
)

plt.close(fig)


# --------------------------------------------------
# 15. SAVE CLASS LABELS
# --------------------------------------------------

with open(
    "model/classes.json",
    "w",
    encoding="utf-8"
) as file:

    json.dump(
        CLASSES,
        file,
        indent=4
    )


# --------------------------------------------------
# 16. FINAL RESULT
# --------------------------------------------------

print("\n" + "=" * 55)
print("FACIAL EXPRESSION RECOGNITION TRAINING COMPLETED")
print("=" * 55)

print(f"Test Accuracy: {test_accuracy * 100:.2f}%")
print(f"Test Loss: {test_loss:.4f}")

print("\nGenerated Files:")

print("1. model/fer.keras")
print("2. model/metrics.json")
print("3. model/history.png")
print("4. model/training_log.csv")
print("5. model/classes.json")

print("\nRestart your Flask application:")
print("python app.py")

print("=" * 55)
