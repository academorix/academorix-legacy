module.exports = function (api) {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
    // Required by Uniwind Pro (must be listed explicitly).
    plugins: ["react-native-worklets/plugin"],
  };
};
