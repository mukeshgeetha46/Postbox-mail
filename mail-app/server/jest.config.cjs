module.exports = {
  testEnvironment: "node",
  transform: {
    "^.+\\.js$": [
      "babel-jest",
      {
        plugins: [
          "@babel/plugin-transform-export-namespace-from",
          "@babel/plugin-transform-modules-commonjs",
        ],
      },
    ],
  },
  transformIgnorePatterns: [
    "/node_modules/(?!.*(?:htmlparser2|domhandler|domutils|dom-serializer|domelementtype|entities)/)",
  ],
};
