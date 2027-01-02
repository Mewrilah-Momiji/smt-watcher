import { getApi, openAnalysis } from './thunderbirdApi';

const api = getApi();

api.action.onClicked.addListener((tab) => {
  void openAnalysis(api, tab.id, true);
});

api.messageDisplayAction.onClicked.addListener((tab) => {
  void openAnalysis(api, tab.id);
});
