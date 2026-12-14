'use strict';
/** Regresión logística en JS puro, entrenada con descenso de gradiente por lotes. */

const sigmoid = (z) => 1 / (1 + Math.exp(-z));

/** Codificación one-hot: un peso por cada nivel de cada factor. */
function createEncoder(factors) {
  const columns = Object.entries(factors).flatMap(([factor, levels]) => levels.map((level) => [factor, level]));
  return {
    columns: columns.map(([factor, level]) => `${factor}=${level}`),
    encode: (testCase) => columns.map(([factor, level]) => (testCase[factor] === level ? 1 : 0)),
  };
}

function predict(model, x) {
  return sigmoid(x.reduce((sum, value, i) => sum + value * model.weights[i], model.bias));
}

function logLoss(probabilities, labels) {
  const eps = 1e-12;
  return -labels.reduce((sum, y, i) => (
    sum + y * Math.log(probabilities[i] + eps) + (1 - y) * Math.log(1 - probabilities[i] + eps)
  ), 0) / labels.length;
}

/** @param {number[][]} X  @param {number[]} y */
function train(X, y, { learningRate = 0.5, epochs = 1500, l2 = 0.01 } = {}) {
  const model = { weights: new Array(X[0].length).fill(0), bias: 0 };
  const lossCurve = [];
  for (let epoch = 0; epoch < epochs; epoch += 1) {
    const gradient = new Array(model.weights.length).fill(0);
    let biasGradient = 0;
    for (let i = 0; i < X.length; i += 1) {
      const error = predict(model, X[i]) - y[i];
      for (let j = 0; j < gradient.length; j += 1) gradient[j] += error * X[i][j];
      biasGradient += error;
    }
    for (let j = 0; j < gradient.length; j += 1) {
      model.weights[j] -= learningRate * (gradient[j] / X.length + l2 * model.weights[j]);
    }
    model.bias -= learningRate * (biasGradient / X.length);
    if (epoch % 100 === 0 || epoch === epochs - 1) {
      lossCurve.push({ epoch, loss: logLoss(X.map((x) => predict(model, x)), y) });
    }
  }
  return { ...model, lossCurve };
}

/** Área bajo la curva ROC (probabilidad de ordenar bien un fallo frente a un éxito). */
function auc(probabilities, labels) {
  const positives = probabilities.filter((_, i) => labels[i] === 1);
  const negatives = probabilities.filter((_, i) => labels[i] === 0);
  if (!positives.length || !negatives.length) return 0.5;
  let wins = 0;
  for (const p of positives) {
    for (const n of negatives) {
      if (p > n) wins += 1;
      else if (p === n) wins += 0.5;
    }
  }
  return wins / (positives.length * negatives.length);
}

module.exports = { createEncoder, train, predict, logLoss, auc };
